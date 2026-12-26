/**
 * «Aggiorna backup» (spec Backup §7.5 e §9): porta nella cartella quello che manca, nell'ordine che la lascia buona in ogni momento. Prima i file, poi
 * i dati riservati, poi l'indice, e solo quando l'indice nuovo è al suo posto si rinomina e si toglie ciò che non serve più.
 * Se un'operazione fallisce ci si ferma lì, senza scrivere altro: è lo stesso stato dell'app chiusa di colpo, e il giro dopo riparte dal diario.
 * Sta fuori dalla schermata: domande, avanzamento e annullamento passano da `hooks`. Lo chiama ui/folderBackup.ts.
 */
import { type BackupData, BackupError } from '../core/export/backup'
import { type FolderIndex, INDEX, MARK, PARTIAL, type ReadIndex, readIndex, README, readmeText, readSealed, type SealedData, splitIndex } from '../core/folderIndex'
import { bigLoss, type Copy, type FolderFile, type FolderJournal, type IndexFile, type Listed, type Lock, pathKey, planUpdate, sealedPath, settle, strangers } from '../core/folderPlan'
import { noRoomText } from '../core/video'
import type { Repo } from '../db/repo'
import { type BackupFolder, FolderError, type FolderErrorCode, type Where } from '../platform/backupFolder'

/** Perché un lavoro sulla cartella si è fermato a metà. */
export type StopReason = 'cancelled' | 'space' | 'missing' | 'denied' | 'failed'

export interface FolderProgress {
  /** «Copio «Lezione 3»…» */
  text: string
  /** «5 di 12» */
  count: string
  /** Da 0 a 1. */
  fraction: number
}

export interface UpdateHooks {
  /** Chiede se togliere molto dalla cartella; falso: non si comincia. */
  confirmLoss(text: string): Promise<boolean>
  /** Fa creare la password (con null) o chiede quella di `lock`; torna il lucchetto da usare, con la sua chiave già aperta, o null se si rinuncia. */
  password(lock: Lock | null): Promise<Lock | null>
  progress(p: FolderProgress): void
  signal: AbortSignal
}

/**
 * Com'è andata. 'declined': si è risposto «Annulla» a una domanda, e non è cambiato niente; 'foreign': nella cartella ha scritto un'altra
 * installazione; 'emptyApp': l'app è vuota e la cartella no; 'newer': il backup è di un'app più nuova. `missed`: i nomi dei file non entrati.
 */
export type UpdateResult =
  | { kind: 'done'; missed: string[] }
  | { kind: 'stopped'; why: StopReason }
  | { kind: 'noRoom'; text: string }
  | { kind: 'foreign' | 'emptyApp'; index: FolderIndex }
  | { kind: 'newer' | 'declined' }

const REASONS: Partial<Record<FolderErrorCode, StopReason>> = { CANCELLED: 'cancelled', NO_SPACE: 'space', MISSING: 'missing', DENIED: 'denied' }

/** Il motivo di un errore che ferma tutto. */
export function stopReason(err: unknown): StopReason {
  const reason = err instanceof FolderError ? REASONS[err.code] : undefined
  if (!reason) console.error(err)
  return reason ?? 'failed'
}

/** Il testo del pannello: di un file riservato non si dice il nome, perché l'avanzamento si vede senza impronta. */
export const progressText = (verb: 'Copio' | 'Ripristino', doc: { name: string; reserved: boolean }): string => `${verb} ${doc.reserved ? 'un file riservato' : `«${doc.name}»`}…`

/** Un diario nuovo, per una cartella che ne è ancora senza. */
export const newJournal = (over: Partial<FolderJournal> = {}): FolderJournal => ({
  folderId: crypto.randomUUID(),
  writerId: crypto.randomUUID(),
  lock: null,
  files: {},
  copying: [],
  cleanup: [],
  sealedData: null,
  plainNotes: [],
  sealedNotes: [],
  missed: {},
  interrupted: false,
  ...over,
})

/** Legge l'indice. Se manca o è rovinato vale quello in arrivo, che è intero ogni volta che il vecchio è già stato tolto: allora `half` è vero. */
export async function loadIndex(folder: BackupFolder, where: Where): Promise<{ read: ReadIndex; half: boolean }> {
  const read = readIndex(await folder.readText(where, INDEX))
  if (read.kind === 'ok' || read.kind === 'newer') return { read, half: false }
  const next = readIndex(await folder.readText(where, PARTIAL))
  return next.kind === 'ok' || next.kind === 'newer' ? { read: next, half: true } : { read, half: false }
}

/** Cambia l'indice senza restare mai senza: il vecchio si toglie solo quando il nuovo è intero sul disco. */
async function writeIndex(folder: BackupFolder, index: FolderIndex): Promise<void> {
  await folder.writeText(PARTIAL, JSON.stringify(index))
  await folder.discard(INDEX)
  await folder.rename(PARTIAL, INDEX)
}

/** Riscrive l'indice com'è, con poche voci cambiate. Con `half` il file in arrivo è l'unico intero: prima diventa l'indice, poi se ne scrive un altro. */
export async function replaceIndex(folder: BackupFolder, index: FolderIndex, half: boolean): Promise<void> {
  if (half) {
    await folder.discard(INDEX)
    await folder.rename(PARTIAL, INDEX)
  }
  await writeIndex(folder, index)
}

/** Mette da parte un indice rovinato, se c'è: può servire a chi vuole provare a recuperarlo. */
async function setAside(folder: BackupFolder, listed: Listed[]): Promise<void> {
  const there = new Set(listed.map(l => pathKey(l.path)))
  if (!there.has(pathKey(INDEX))) return
  const base = 'SessionTracker (rovinato)'
  let name = `${base}.json`
  for (let n = 2; there.has(pathKey(name)); n++) name = `${base} (${n}).json`
  await folder.rename(INDEX, name)
}

/** Il lucchetto buono è quello del diario, tranne se l'app si è chiusa cambiando la password, quando la cartella aveva già quello nuovo. */
export function settleLock({ pendingLock, ...journal }: FolderJournal, index: FolderIndex | null): FolderJournal {
  return pendingLock && index?.lock?.key === pendingLock.key ? { ...journal, lock: pendingLock } : journal
}

/** La parte cifrata di un indice, se il telefono ha la chiave e si legge. */
async function peek(folder: BackupFolder, index: FolderIndex): Promise<SealedData | null> {
  if (!index.sealedData || !index.lock || !(await folder.hasKey(index.lock.keyId))) return null
  try {
    return readSealed(await folder.openText('mine', index.sealedData, index.lock.keyId))
  } catch (err) {
    if (unreadable(err)) return null
    throw err
  }
}

/** Vero se l'errore riguarda solo la parte cifrata, che è rovinata o non c'è, e non la cartella. */
export const unreadable = (err: unknown): boolean => err instanceof BackupError || (err instanceof FolderError && ['DAMAGED', 'NOT_FOUND', 'FAILED'].includes(err.code))

/** Vero se in un indice c'è qualcosa da perdere. */
const hasContent = ({ data, sealedData }: FolderIndex): boolean => sealedData !== undefined || data.notes.length + data.tasks.length + data.documents.length > 0

export async function updateFolder(repo: Repo, folder: BackupFolder, hooks: UpdateHooks): Promise<UpdateResult> {
  const stop = () => void folder.cancel().catch(() => {})
  hooks.signal.addEventListener('abort', stop)
  try {
    return await run(repo, folder, hooks)
  } catch (err) {
    return { kind: 'stopped', why: stopReason(err) }
  } finally {
    hooks.signal.removeEventListener('abort', stop)
  }
}

async function run(repo: Repo, folder: BackupFolder, hooks: UpdateHooks): Promise<UpdateResult> {
  const mine = await folder.mine()
  if (mine?.state !== 'ok') return { kind: 'stopped', why: mine?.state ?? 'missing' }

  // Di chi è la cartella
  const { read, half } = await loadIndex(folder, 'mine')
  if (read.kind === 'newer') return { kind: 'newer' }
  const index = read.kind === 'ok' ? read.index : null
  const saved = await repo.getSetting<FolderJournal | null>('folderJournal', null)
  if (index && (index.folderId !== saved?.folderId || index.writerId !== saved.writerId)) return { kind: 'foreign', index }
  if (index && hasContent(index) && (await repo.isEmpty())) return { kind: 'emptyApp', index }
  let journal = saved ? settleLock(saved, index) : newJournal()
  const save = (over: Partial<FolderJournal>): Promise<void> => {
    journal = { ...journal, ...over }
    return repo.setSetting('folderJournal', journal)
  }

  // Cosa c'è davvero. I dati riservati buoni sono quelli che l'indice nomina: il diario può essersi fermato un passo prima.
  const listed = await folder.list('mine')
  const sealedData = index ? (index.sealedData ?? null) : journal.sealedData
  const settled = settle({ ...journal, copying: journal.copying.filter(f => f.path !== sealedData) }, listed)
  const oldSealed = (path: string | null): FolderFile[] => {
    const there = path === null ? undefined : listed.find(l => pathKey(l.path) === pathKey(path))
    return there ? [{ ...there, sha256: '', keyId: journal.lock?.keyId ?? '' }] : []
  }
  const found: Pick<FolderJournal, 'files' | 'sealedData' | 'cleanup'> = {
    files: settled.files,
    sealedData,
    cleanup: [...settled.cleanup, ...(journal.sealedData === sealedData ? [] : oldSealed(journal.sealedData))],
  }
  if (index && saved) {
    // Se è tornata una copia vecchia della cartella, dentro c'è roba che il diario ha già tolto o cambiato.
    const inside = index.sealedData === saved.sealedData ? null : await peek(folder, index)
    const named = [...Object.values(index.files), ...index.cleanup, ...Object.values(inside?.files ?? {}), ...(inside?.cleanup ?? [])]
    const old = strangers(named, [...Object.values(saved.files), ...saved.cleanup], listed)
    const doubtful = new Set(old.map(f => pathKey(f.path)))
    for (const [id, file] of Object.entries(settled.files)) {
      // Stesso nome e stessa grandezza, ma due impronte: non si sa quale dei due sia, e si ricopia.
      if (!doubtful.has(pathKey(file.path))) continue
      delete settled.files[id]
      old.push(file)
    }
    found.cleanup.push(...old)
  }
  const debris = new Set(settled.leftovers.map(f => pathKey(f.path)))
  /** I nomi occupati: quelli che c'erano, meno gli avanzi, più quelli che si aggiungono. */
  const occupied: Listed[] = listed.filter(l => !debris.has(pathKey(l.path)))

  // Le domande, prima di toccare qualcosa
  let data = await repo.exportData()
  const first = planUpdate(data.documents, settled.files, occupied, journal.lock?.keyId ?? null)
  const loss = lossOf(first.remove.length, journal, index, data)
  if (loss !== null && !(await hooks.confirmLoss(loss))) return { kind: 'declined' }

  /** Fa in modo che la chiave dei riservati ci sia, se serve. Il lucchetto si salva prima di usarla: senza, i file cifrati non si aprirebbero più. */
  const ensureKey = async (): Promise<boolean> => {
    if (![...data.notes, ...data.documents].some(r => r.reserved)) return true
    if (journal.lock && (await folder.hasKey(journal.lock.keyId))) return true
    const lock = await hooks.password(journal.lock)
    if (!lock) return false
    await save({ lock })
    await folder.keepKey(lock.keyId)
    return true
  }
  if (!(await ensureKey())) return { kind: 'declined' }
  const planned = planUpdate(data.documents, settled.files, occupied, journal.lock?.keyId ?? null).copy
  if (planned.length > 0) {
    const free = (await folder.freeSpace()).folder
    const text = free === null ? null : noRoomText(planned.map(c => c.doc.size), free)
    if (text !== null) return { kind: 'noRoom', text }
  }

  // Si comincia: gli avanzi dell'altra volta, l'indice rimasto a metà, i file fissi
  await save({ ...found, interrupted: true, missed: {} })
  if (read.kind === 'broken' || half) await setAside(folder, listed)
  if (half) await folder.rename(PARTIAL, INDEX)
  for (const file of settled.leftovers) await folder.remove(file)
  // Tolti: se restassero nel diario, il giro dopo scambierebbe per avanzi le copie buone con lo stesso nome.
  await save({ copying: [] })
  const there = new Set(listed.map(l => pathKey(l.path)))
  if (!there.has(pathKey(MARK)) || (await folder.readText('mine', MARK)) === '') await folder.writeText(MARK, journal.folderId)
  if (!there.has(pathKey(README))) await folder.writeText(README, readmeText())

  // I file, finché non manca più niente: intanto l'app si usa, e può arrivarne uno o diventare riservato
  const failed = new Map<string, { sealed: boolean; why: 'gone' | 'failed' }>()
  let done = 0
  let bytes = 0
  let plan = first
  for (;;) {
    data = await repo.exportData()
    if (!(await ensureKey())) return { kind: 'stopped', why: 'cancelled' }
    plan = planUpdate(data.documents, journal.files, occupied, journal.lock?.keyId ?? null)
    const todo = plan.copy.filter(c => failed.get(c.doc.id)?.sealed !== c.sealed)
    if (todo.length === 0) break
    const count = done + todo.length
    const total = Math.max(1, todo.reduce((sum, c) => sum + c.doc.size, bytes))
    for (const copy of todo) {
      if (hooks.signal.aborted) throw new FolderError('CANCELLED')
      const { doc } = copy
      const tell = (part: number) => hooks.progress({ text: progressText('Copio', doc), count: `${done + 1} di ${count}`, fraction: Math.min(1, (bytes + part * doc.size) / total) })
      tell(0)
      // Eliminato o cambiato dopo il piano: lo sistema il prossimo giro, senza lasciare intanto in chiaro qualcosa di riservato.
      if ((await repo.isReserved(doc.id)) === copy.sealed) {
        const why = await copyOne(copy, tell)
        if (why) failed.set(doc.id, { sealed: copy.sealed, why })
      }
      done++
      bytes += doc.size
    }
  }

  /** Copia un file. Un errore che riguarda solo lui non ferma gli altri: torna perché. */
  async function copyOne({ doc, path, sealed, replaces }: Copy, tell: (part: number) => void): Promise<'gone' | 'failed' | null> {
    const keyId = sealed ? (journal.lock?.keyId ?? null) : null
    const before = journal.copying
    await save({ copying: [...before, { path, size: doc.size, modified: 0, sha256: '', ...(keyId !== null && { keyId }) }] })
    try {
      const file = await folder.copyIn(doc.fileName, path, keyId, tell)
      occupied.push(file)
      await save({ copying: before, files: { ...journal.files, [doc.id]: file }, cleanup: replaces ? [...journal.cleanup, replaces] : journal.cleanup })
      return null
    } catch (err) {
      if (!(err instanceof FolderError) || !['NOT_FOUND', 'FAILED', 'DAMAGED'].includes(err.code)) throw err
      // Resta tra quelle in corso: se un pezzo è rimasto lì, lo toglie il prossimo aggiornamento.
      return err.code === 'NOT_FOUND' ? 'gone' : 'failed'
    }
  }

  // I dati: prima i riservati in un file nuovo, poi l'indice
  if (hooks.signal.aborted) throw new FolderError('CANCELLED')
  const lock = journal.lock
  const gone = new Set(plan.remove.map(f => f.path))
  const renames = new Map(plan.rename.map(r => [r.id, r]))
  const files: Record<string, IndexFile> = {}
  for (const [id, file] of Object.entries(journal.files)) {
    const move = renames.get(id)
    if (!gone.has(file.path)) files[id] = move ? { ...file, path: move.to, was: move.from } : file
  }
  const cleanup = [...journal.cleanup, ...plan.remove, ...oldSealed(journal.sealedData)]
  // Prima le copie in chiaro: possono essere di qualcosa che adesso è riservato.
  cleanup.sort((a, b) => Number(a.keyId !== undefined) - Number(b.keyId !== undefined))
  const path = sealedPath()
  const split = splitIndex(data, files, cleanup, { folderId: journal.folderId, writerId: journal.writerId, lock, sealedData: path })
  await save({ files, cleanup, ...(split.sealed && lock && { copying: [...journal.copying, { path, size: 0, modified: 0, sha256: '', keyId: lock.keyId }] }) })
  if (split.sealed && lock) await folder.sealText(path, JSON.stringify(split.sealed), lock.keyId)
  await writeIndex(folder, split.index)

  // Da qui il backup nuovo vale. Quello che resta da fare è solo ordine.
  const valid = (f: FolderFile | undefined) => f !== undefined && (f.keyId === undefined || f.keyId === lock?.keyId)
  const missed = data.documents.filter(d => failed.has(d.id) && !valid(files[d.id]))
  await repo.setSetting('lastFolderBackupAt', data.exportedAt)
  await save({
    copying: journal.copying.filter(f => f.path !== path),
    sealedData: split.sealed ? path : null,
    plainNotes: data.notes.filter(n => !n.reserved).map(n => n.id),
    sealedNotes: data.notes.filter(n => n.reserved).map(n => n.id),
    missed: Object.fromEntries(missed.map(d => [d.id, failed.get(d.id)!.why])),
  })
  // Prima si toglie: tra i file di troppo può esserci la copia in chiaro di qualcosa di riservato. Uno che non è più come l'avevamo lasciato è di chi l'ha cambiato: resta lì.
  for (const file of cleanup) await folder.remove(file)
  for (const { from, to } of plan.rename) await folder.rename(from, to)
  await save({ files: Object.fromEntries(Object.entries(files).map(([id, { was: _, ...file }]) => [id, file])), cleanup: [], interrupted: false })
  return { kind: 'done', missed: missed.map(d => d.name) }
}

/** La domanda se sparirebbe molto, confrontando con l'ultimo backup; null se non serve chiedere. */
function lossOf(files: number, journal: FolderJournal, index: FolderIndex | null, data: BackupData): string | null {
  const notes = [...journal.plainNotes, ...journal.sealedNotes]
  const tasks = index?.data.tasks ?? []
  const [myNotes, myTasks] = [new Set(data.notes.map(n => n.id)), new Set(data.tasks.map(t => t.id))]
  const lost = { files, notes: notes.filter(id => !myNotes.has(id)).length, tasks: tasks.filter(t => !myTasks.has(t.id)).length }
  return bigLoss(lost, { notes: notes.length, tasks: tasks.length })
}

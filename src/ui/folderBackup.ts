/**
 * Il backup nella cartella, fuori dalle schermate (spec Backup §7.1-7.7): quale cartella è, se risponde, il lavoro in corso, la scelta e la password.
 * Lo stato è uno solo per tutta l'app, quindi un lavoro continua e le scritte restano anche uscendo dalla schermata. L'aggiornamento è in
 * folderUpdate.ts, il ripristino in folderRestore.ts. Lo usano BackupScreen, App.vue (la scritta del menù) e i pannelli di note e file (`warnIfPlain`).
 */
import { computed, readonly, shallowRef } from 'vue'
import { fullDate } from '../core/dates'
import { type FolderIndex, MARK, type SealedData } from '../core/folderIndex'
import { type FolderCounts, folderCounts, type FolderJournal, type Lock, placeText, SEALED_FOLDER } from '../core/folderPlan'
import { restoredText } from '../core/restoreText'
import type { Repo } from '../db/repo'
import { backupFolder as folder, FolderError, type Place, type Where } from '../platform/backupFolder'
import { useBusy } from './busy'
import { useConfirm } from './confirm'
import { adoptFolder, neededLock, openSealed, planRestore, restoreFolder } from './folderRestore'
import { type FolderProgress, loadIndex, newJournal, replaceIndex, settleLock, stopReason, updateFolder } from './folderUpdate'
import { usePasswordSheet } from './passwordSheet'
import { usePlayer } from './player'
import { askUnlock } from './reserved'
import { useRestoreSheet } from './restoreSheet'
import { useSnackbar } from './snackbar'
import { useLiveQuery } from './useLiveQuery'

export const PROTECT = 'Proteggi i contenuti riservati del backup'
const NEWER = "Questo backup è di una versione più recente: aggiorna l'app."
const BROKEN = 'I dati di questo backup sono rovinati. I file non riservati si aprono dal gestore file.'
const GONE = {
  missing: "La cartella non si trova. Rimettila dov'era, o sceglila di nuovo.",
  denied: "L'app non può più usare la cartella: sceglila di nuovo.",
}

/** La cartella dell'app; undefined finché il telefono non risponde, null se non ce n'è una. */
const place = shallowRef<Place | null | undefined>(undefined)
const state = shallowRef<'ok' | keyof typeof GONE>('ok')
/** Quello che è andato storto l'ultima volta. */
const problem = shallowRef<string | null>(null)
const job = shallowRef<({ title: string } & FolderProgress) | null>(null)
let abort: AbortController | null = null

const busy = useBusy()
const snackbar = useSnackbar()
const confirm = useConfirm()
const passwords = usePasswordSheet()
const restores = useRestoreSheet()

const journalOf = (repo: Repo) => repo.getSetting<FolderJournal | null>('folderJournal', null)
const isOurs = (index: FolderIndex, journal: FolderJournal | null) => index.folderId === journal?.folderId && index.writerId === journal.writerId

/** Guarda se la cartella c'è ancora. Durante un lavoro no: lo dice lui. */
async function refresh(): Promise<void> {
  if (job.value) return
  try {
    const mine = await folder.mine()
    place.value = mine?.place ?? null
    state.value = mine?.state ?? 'ok'
  } catch (err) {
    console.error(err)
    place.value ??= null
  }
}

/** Fa un lavoro alla volta sulla cartella; se non si può cominciare lo dice. */
async function alone<T>(work: () => Promise<T>, kind: 'backup' | 'restore' = 'backup'): Promise<T | undefined> {
  if (!folder.available()) return void snackbar.show('Si usa dal telefono.')
  const free = busy.claim(kind)
  if (!free) return void snackbar.show(busy.text())
  problem.value = null
  try {
    return await work()
  } finally {
    free()
  }
}

/** Dice perché un lavoro si è fermato. Di una cartella appena scelta, che non è ancora quella dell'app, `state` non sa niente. */
function tellStop(err: unknown, where: Where = 'mine'): void {
  const why = typeof err === 'string' ? (err as ReturnType<typeof stopReason>) : stopReason(err)
  if (why === 'missing' || why === 'denied') {
    if (where === 'mine') state.value = why
    else problem.value = GONE[why]
  }
  if (why === 'space') problem.value = 'Spazio insufficiente.'
  else if (why === 'failed') problem.value = 'Qualcosa non ha funzionato. Riprova.'
}

/** Di quando è un backup e quanti file ha; di quelli riservati si sa solo il numero. */
async function describe(index: FolderIndex, where: Where): Promise<string> {
  const sealed = (await folder.list(where)).filter(f => f.path.startsWith(`${SEALED_FOLDER}/`)).length - (index.sealedData ? 1 : 0)
  return `un backup del ${fullDate(index.exportedAt)}, con ${Object.keys(index.files).length + Math.max(0, sealed)} file`
}

/** La cartella ha già un backup che non è il nostro: non ci si scrive. */
async function offerRestore(repo: Repo, text: string, where: Where): Promise<void> {
  if (await confirm.ask(`Qui c'è già ${text}. L'app non ci scrive sopra.`, 'Ripristina', "Scegli un'altra")) return restore(repo, where)
  return choose(repo)
}

/** Fa scegliere la cartella. Quella di prima si riconosce, anche in un altro posto; in una vuota si ricomincia da zero, con la stessa password. */
async function choose(repo: Repo): Promise<void> {
  if (!folder.available()) return snackbar.show('Si usa dal telefono.')
  // Il selettore si apre prima di prendere il posto: se non rispondesse, non resterebbe un lavoro in corso per sempre.
  if (busy.work.value !== null) return snackbar.show(busy.text())
  const picked = await folder.pick().catch(err => tellStop(err))
  if (!picked) return
  const next = await alone(async () => {
    try {
      return await take(repo)
    } catch (err) {
      return tellStop(err, 'picked')
    }
  })
  await refresh()
  await next?.()
}

/** Guarda cosa c'è nella cartella scelta, e se si può la fa diventare quella dell'app. Torna quello che resta da chiedere o da dire, a lavoro finito. */
async function take(repo: Repo): Promise<(() => Promise<void>) | undefined> {
  const { read } = await loadIndex(folder, 'picked')
  const journal = await journalOf(repo)
  const mark = await folder.readText('picked', MARK)
  const ours = read.kind === 'ok' ? isOurs(read.index, journal) : journal !== null && mark === journal.folderId
  if (read.kind === 'newer' || (read.kind === 'broken' && !ours)) {
    return async () => {
      if (await confirm.ask(read.kind === 'newer' ? NEWER : BROKEN, "Scegli un'altra")) await choose(repo)
    }
  }
  if (read.kind === 'ok' && !ours) {
    const text = await describe(read.index, 'picked')
    return () => offerRestore(repo, text, 'picked')
  }
  const lost = state.value !== 'ok'
  await folder.adopt()
  // Si dice dopo refresh, che legge il nome del posto: se no, tornare alla schermata sembrerebbe un tocco andato a vuoto.
  const say = async () => {
    if (ours && lost) snackbar.show('Cartella ritrovata.')
    else if (place.value) snackbar.show(`Il backup andrà nella cartella ${placeText(place.value)}.`)
  }
  if (ours) return say
  const fresh = newJournal({ ...(journal && { writerId: journal.writerId, lock: journal.lock }) })
  // Un .nomedia pieno è di un altro backup mai finito, o di un'altra app: il primo diventa nostro, l'altro resta com'è.
  if (!mark || /^[0-9a-f-]{36}$/.test(mark)) await folder.writeText(MARK, fresh.folderId)
  await repo.setSetting('lastFolderBackupAt', null)
  await repo.setSetting('folderJournal', fresh)
  return say
}

/** Fa creare una password, dopo l'impronta: se no, chi trova il telefono sbloccato ne metterebbe una sua. Null se si rinuncia. */
async function newLock(): Promise<Lock | null> {
  if (!(await askUnlock(PROTECT))) return null
  const password = await passwords.create(false)
  return password === null ? null : folder.newKey(password)
}

/** Apre la chiave di `lock`; falso se la password non è quella. */
async function tryPassword(lock: Lock, password: string): Promise<boolean> {
  try {
    await folder.unlock(lock, password)
    return true
  } catch (err) {
    if (err instanceof FolderError && err.code === 'WRONG_PASSWORD') return false
    throw err
  }
}

/** Chiede la password di `lock`. */
const enterPassword = (lock: Lock) =>
  passwords.enter(password => tryPassword(lock, password))

/** La chiave dei riservati, quando l'aggiornamento non la trova: con una password nuova, o con quella di prima. */
async function password(lock: Lock | null): Promise<Lock | null> {
  if (lock) {
    const answer = await enterPassword(lock)
    if (answer !== 'forgot') return answer && lock
  }
  return newLock()
}

async function update(repo: Repo): Promise<void> {
  const next = await alone(() => runUpdate(repo))
  await next?.()
}

/** «Aggiorna backup», con il posto già preso. Torna quello che resta da chiedere, a lavoro finito. */
async function runUpdate(repo: Repo): Promise<(() => Promise<void>) | undefined> {
  const mine = (abort = new AbortController())
  const title = 'Backup in corso…'
  job.value = { title, text: '', count: '', fraction: 0 }
  try {
    // Il punto dell'audio in ascolto è ancora nel lettore: prima si riporta nella scheda.
    await usePlayer().collect(repo).catch(err => console.error(err))
    const result = await updateFolder(repo, folder, {
      confirmLoss: text => confirm.ask(text, 'Togli'),
      password,
      progress: p => (job.value = { title, ...p }),
      signal: mine.signal,
    })
    if (result.kind === 'done') {
      const n = result.missed.length
      state.value = 'ok'
      snackbar.show(n === 0 ? 'Backup aggiornato.' : `Backup aggiornato, ma ${n === 1 ? '1 file non è entrato' : `${n} file non sono entrati`}.`)
    } else if (result.kind === 'stopped') tellStop(result.why)
    else if (result.kind === 'noRoom') problem.value = result.text
    else if (result.kind === 'newer') problem.value = NEWER
    else if ('index' in result) {
      const text = await describe(result.index, 'mine')
      if (result.kind === 'foreign') return () => offerRestore(repo, text, 'mine')
      return async () => {
        if (await confirm.ask(`L'app è vuota, ma nella cartella c'è ${text}. Aggiornandolo andrebbe perso.`, 'Ripristina')) await restore(repo, 'mine')
      }
    }
  } catch (err) {
    tellStop(err)
  } finally {
    job.value = null
  }
}

/** Una password nuova per la stessa chiave: i file già cifrati non si rifanno, basta riscrivere l'indice. */
async function changePassword(repo: Repo): Promise<void> {
  const next = await alone(async () => {
    try {
      return await change(repo)
    } catch (err) {
      snackbar.show('La password non è cambiata.')
      return tellStop(err)
    }
  })
  await next?.()
}

async function change(repo: Repo): Promise<(() => Promise<void>) | undefined> {
  const saved = await journalOf(repo)
  if (!saved?.lock) return
  const mine = await folder.mine()
  if (mine?.state !== 'ok') throw new FolderError(mine?.state === 'denied' ? 'DENIED' : 'MISSING')
  const { read, half } = await loadIndex(folder, 'mine')
  if (read.kind === 'newer') {
    problem.value = NEWER
    return
  }
  if (read.kind === 'ok' && !isOurs(read.index, saved)) {
    const text = await describe(read.index, 'mine')
    return () => offerRestore(repo, text, 'mine')
  }
  const journal = settleLock(saved, read.kind === 'ok' ? read.index : null)
  if (!journal.lock) return

  if (!(await folder.hasKey(journal.lock.keyId))) {
    const answer = await enterPassword(journal.lock)
    if (answer === null) return
    if (answer === 'forgot') {
      const lock = await newLock()
      if (!lock) return
      await repo.setSetting('folderJournal', { ...journal, lock })
      await folder.keepKey(lock.keyId)
      // Con una chiave nuova i riservati della cartella non si aprono più: si ricopiano subito.
      return runUpdate(repo)
    }
    await folder.keepKey(journal.lock.keyId)
  }
  if (!(await askUnlock('Cambia la password del backup'))) return
  const text = await passwords.create(true)
  if (text === null) return
  const lock = await folder.changePassword(journal.lock.keyId, text)
  // Prima la cartella: se non risponde non cambia niente. Il diario segna che sta per cambiare, per riconoscere il lucchetto nuovo se l'app si chiude in mezzo.
  await repo.setSetting('folderJournal', { ...journal, pendingLock: lock })
  // Senza un indice, con uno rovinato o ancora con la chiave di prima, lo scrive il prossimo aggiornamento.
  if (read.kind === 'ok' && read.index.lock?.keyId === lock.keyId) await replaceIndex(folder, { ...read.index, lock }, half)
  await repo.setSetting('folderJournal', { ...journal, lock })
  snackbar.show('Password cambiata.')
}

/** «Ripristina» dalla cartella dell'app, o da quella appena scelta. */
async function restore(repo: Repo, where: Where): Promise<void> {
  const next = await alone(async () => {
    try {
      return await runRestore(repo, where)
    } catch (err) {
      return tellStop(err, where)
    } finally {
      job.value = null
    }
  }, 'restore')
  await refresh()
  await next?.()
}

/** «Ripristina da un backup»: prima si sceglie la cartella. */
async function restoreFrom(repo: Repo): Promise<void> {
  if (!folder.available()) return snackbar.show('Si usa dal telefono.')
  if (busy.work.value !== null) return snackbar.show(busy.text())
  if (await folder.pick().catch(err => tellStop(err))) await restore(repo, 'picked')
}

async function runRestore(repo: Repo, where: Where): Promise<(() => Promise<void>) | undefined> {
  const { read, half } = await loadIndex(folder, where)
  if (read.kind === 'none') return void snackbar.show("Qui non c'è un backup di SessionTracker.")
  if (read.kind !== 'ok') {
    const text = read.kind === 'newer' ? NEWER : BROKEN
    if (where === 'mine') return void (problem.value = text)
    return async () => {
      if (await confirm.ask(text, "Scegli un'altra")) await restoreFrom(repo)
    }
  }
  const { index } = read
  const lock = neededLock(index)
  let sealed: SealedData | null = null
  const locked = lock !== undefined && !(await folder.hasKey(lock.keyId))
  /** Un errore della cartella mentre si prova la password: il pannello si chiude, e si dice qui. */
  let broke: unknown = null
  const look = async () => {
    const opened = await openSealed(folder, where, index)
    sealed = opened === 'damaged' ? null : opened
    return { plan: await planRestore(repo, index, sealed), damaged: opened === 'damaged' }
  }
  const first = locked ? { plan: await planRestore(repo, index, null), damaged: false } : await look()

  const answer = await restores.ask({
    at: index.exportedAt,
    ...first,
    locked,
    async unlock(password) {
      try {
        return lock && (await tryPassword(lock, password)) ? await look() : null
      } catch (err) {
        broke = err
        throw err
      }
    },
  })
  if (broke) throw broke
  if (!answer) return
  if (!answer.sealed) sealed = null

  // Diventa la cartella dell'app se l'app non ne ha una, o se è la sua: ci aveva scritto un altro telefono, o manca il diario. Senza i riservati no: il
  // prossimo aggiornamento li toglierebbe. Con una password mai usata qui serve l'impronta: se no, chi trova il telefono sbloccato ne metterebbe una sua.
  const journal = await journalOf(repo)
  const free = !journal || (await folder.mine()) === null || (index.folderId === journal.folderId && index.writerId !== journal.writerId)
  const adopt = free && answer.sealed && (!locked || (await askUnlock(PROTECT)))

  const mine = (abort = new AbortController())
  const title = 'Ripristino in corso…'
  job.value = { title, text: '', count: '', fraction: 0 }
  const result = await restoreFolder(repo, folder, where, index, { sealed, take: answer.take }, { progress: p => (job.value = { title, ...p }), signal: mine.signal })
  if (result.kind === 'noRoom') problem.value = result.text
  else if (result.kind === 'failed') problem.value = 'Ripristino non riuscito: i dati non sono cambiati.'
  else if (result.kind === 'stopped') {
    tellStop(result.why, where)
    problem.value = `${result.why === 'space' ? 'Spazio finito. ' : ''}Ripristino interrotto. Rifallo per completarlo.`
  } else {
    if (adopt) await adoptFolder(repo, folder, where, index, sealed, half)
    const text = restoredText(result, result.lost, answer.sealed)
    snackbar.show(text)
    if (result.lost.length > 0) problem.value = text
  }
}

/** Se qualcosa di appena diventato riservato è già in chiaro nella cartella, lo dice. */
export async function warnIfPlain(repo: Repo, id: string): Promise<void> {
  const journal = await journalOf(repo)
  const file = journal?.files[id]
  if ((file && file.keyId === undefined) || journal?.plainNotes.includes(id)) {
    snackbar.show('Nella cartella di backup resta in chiaro fino al prossimo aggiornamento.')
  }
}

/** Quello che si sa della cartella dal diario. */
export interface FolderStatus {
  journal: FolderJournal
  /** Quando è finito l'ultimo aggiornamento; null se mai. */
  last: number | null
  counts: FolderCounts
  /** I nomi dei file non entrati l'ultima volta. */
  missed: string[]
}

/** Lo stato del backup, sempre attuale: undefined finché il database non risponde, null se non c'è una cartella. */
export function useFolderStatus(repo: Repo) {
  return useLiveQuery<FolderStatus | null | undefined>(async () => {
    const journal = await journalOf(repo)
    // Senza cartella non si leggono le schede: questa lettura riparte a ogni loro modifica.
    if (!journal) return null
    const [last, docs, notes] = await Promise.all([repo.getSetting<number | null>('lastFolderBackupAt', null), repo.allDocuments(), repo.reservedNoteIds()])
    return { journal, last, counts: folderCounts(docs, notes, journal), missed: docs.filter(d => journal.missed[d.id]).map(d => d.name) }
  }, undefined)
}

export function useFolderBackup() {
  return {
    place: readonly(place),
    /** La cartella non si trova o non si può più usare. */
    needsFolder: computed(() => state.value !== 'ok'),
    problem: computed(() => (state.value === 'ok' ? problem.value : GONE[state.value])),
    /** L'avanzamento, durante un lavoro. */
    job: readonly(job),
    refresh,
    choose,
    update,
    restore,
    restoreFrom,
    changePassword,
    /** Ferma il lavoro in corso: quello già copiato resta. */
    cancel: (): void => abort?.abort(),
  }
}

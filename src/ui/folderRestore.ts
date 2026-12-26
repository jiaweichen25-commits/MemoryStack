/**
 * Ripristinare da una cartella di backup (spec Backup §7.8 e §9): prima i dati, in un colpo solo, poi i file che mancano, uno alla volta, ognuno
 * controllato prima di andare al suo posto. Dall'app non si cancella mai niente, quindi fermandosi a metà basta rifarlo. Alla fine la cartella
 * può diventare quella dell'app (`adoptFolder`). Sta fuori dalla schermata: lo chiama ui/folderBackup.ts.
 */
import type { BackupData } from '../core/export/backup'
import { type FolderIndex, joinIndex, readSealed, type SealedData } from '../core/folderIndex'
import type { FolderJournal, IndexFile, Lock } from '../core/folderPlan'
import type { Document } from '../core/model'
import { compare, merge, type Take } from '../core/restore'
import type { Missing } from '../core/restoreText'
import { noRoomText } from '../core/video'
import type { Repo } from '../db/repo'
import { type BackupFolder, FolderError, type Where } from '../platform/backupFolder'
import { listDocumentFiles } from '../platform/documentFiles'
import { bootstrap } from './bootstrap'
import { type FolderProgress, newJournal, progressText, replaceIndex, stopReason, type StopReason, unreadable } from './folderUpdate'
import { useMediaImport } from './mediaImport'
import { usePlayer } from './player'

/** Cosa farebbe un ripristino. */
export interface RestorePlan {
  /** L'app è vuota: torna tutto com'era. */
  empty: boolean
  missing: Missing
  /** I nomi di ciò che c'è in tutti e due, ma diverso. */
  differ: string[]
}

export interface RestoreChoice {
  /** I dati riservati, già aperti; null per ripristinare senza, o se non ce ne sono. */
  sealed: SealedData | null
  take: Take
}

export type RestoreResult =
  | { kind: 'done'; files: number; notes: number; tasks: number; lost: string[] }
  | { kind: 'stopped'; why: StopReason }
  | { kind: 'noRoom'; text: string }
  | { kind: 'failed' }

/** Legge la parte cifrata; la chiave deve già esserci. Null se non ce n'è una, 'damaged' se è rovinata: allora il resto si può ripristinare lo stesso. */
export async function openSealed(folder: BackupFolder, where: Where, index: FolderIndex): Promise<SealedData | null | 'damaged'> {
  if (!index.sealedData || !index.lock) return null
  try {
    const sealed = readSealed(await folder.openText(where, index.sealedData, index.lock.keyId))
    joinIndex(index, sealed)
    return sealed
  } catch (err) {
    if (unreadable(err)) return 'damaged'
    throw err
  }
}

/** Il lucchetto che serve per aprire qualcosa in questa cartella; undefined se non c'è niente di cifrato con la sua chiave. */
export function neededLock({ lock, sealedData, files }: FolderIndex): Lock | undefined {
  return sealedData !== undefined || Object.values(files).some(f => f.keyId !== undefined && f.keyId === lock?.keyId) ? lock : undefined
}

/** Le schede il cui file va rimesso: quelle del backup, o che nella cartella hanno un file, e che nell'app non l'hanno. */
function wanting(docs: Document[], data: BackupData, files: Record<string, IndexFile>, present: string[]): Document[] {
  const here = new Set(present)
  const theirs = new Set(data.documents.map(d => d.id))
  return docs.filter(d => !here.has(d.fileName) && (theirs.has(d.id) || Object.hasOwn(files, d.id)))
}

/** Prepara il riepilogo, senza cambiare niente. */
export async function planRestore(repo: Repo, index: FolderIndex, sealed: SealedData | null): Promise<RestorePlan> {
  const { data, files } = joinIndex(index, sealed)
  const app = await repo.exportData()
  const { missing, differ } = compare(app, data)
  const back = wanting(merge(app, data, 'app', 0).documents, data, files, await listDocumentFiles()).filter(d => Object.hasOwn(files, d.id))
  return {
    empty: await repo.isEmpty(),
    missing: { files: back.length, bytes: back.reduce((sum, d) => sum + d.size, 0), notes: missing.notes, tasks: missing.tasks },
    differ,
  }
}

export async function restoreFolder(
  repo: Repo,
  folder: BackupFolder,
  where: Where,
  index: FolderIndex,
  { sealed, take }: RestoreChoice,
  hooks: { progress(p: FolderProgress): void; signal: AbortSignal },
): Promise<RestoreResult> {
  const { data, files } = joinIndex(index, sealed)
  let plan: RestorePlan
  try {
    plan = await planRestore(repo, index, sealed)
    const text = plan.missing.files === 0 ? null : noRoomText([plan.missing.bytes], (await folder.freeSpace()).phone)
    if (text !== null) return { kind: 'noRoom', text }
  } catch (err) {
    return { kind: 'stopped', why: stopReason(err) }
  }

  // I dati. L'audio in ascolto sta fermo, e il lettore non scrive nelle schede che stanno cambiando.
  const resumePlayer = await usePlayer().suspend(repo)
  try {
    await repo.mergeBackup(data, take)
    // I dati del backup possono essere vecchi: si rifanno i passi dell'avvio.
    await bootstrap(repo)
  } catch (err) {
    console.error(err)
    return { kind: 'failed' }
  } finally {
    resumePlayer()
  }

  // I file: ogni scheda ha già il suo posto, e finché il file non arriva dice «File mancante».
  const todo = wanting(await repo.allDocuments(), data, files, await listDocumentFiles())
  const total = Math.max(1, todo.reduce((sum, d) => sum + d.size, 0))
  const lost: string[] = []
  let bytes = 0
  const stop = () => void folder.cancel().catch(() => {})
  hooks.signal.addEventListener('abort', stop)
  try {
    for (const [i, doc] of todo.entries()) {
      if (hooks.signal.aborted) throw new FolderError('CANCELLED')
      const tell = (part: number) => hooks.progress({ text: progressText('Ripristino', doc), count: `${i + 1} di ${todo.length}`, fraction: Math.min(1, (bytes + part * doc.size) / total) })
      tell(0)
      if (await bringBack(folder, where, files[doc.id], doc.fileName, tell)) useMediaImport().landedFile(doc.fileName)
      else lost.push(doc.name)
      bytes += doc.size
    }
  } catch (err) {
    return { kind: 'stopped', why: stopReason(err) }
  } finally {
    hooks.signal.removeEventListener('abort', stop)
  }
  return { kind: 'done', files: todo.length - lost.length, notes: plan.missing.notes, tasks: plan.missing.tasks, lost }
}

/** Rimette un file; falso se nella cartella non c'è, non è più lui o non si può aprire. Se una rinomina non ha fatto in tempo, ha ancora il nome di prima. */
async function bringBack(folder: BackupFolder, where: Where, file: IndexFile | undefined, fileName: string, tell: (part: number) => void): Promise<boolean> {
  if (!file) return false
  const { was, ...entry } = file
  for (const path of was === undefined ? [entry.path] : [entry.path, was]) {
    try {
      await folder.copyOut(where, { ...entry, path }, fileName, tell)
      return true
    } catch (err) {
      if (!(err instanceof FolderError) || !['NOT_FOUND', 'DAMAGED', 'FAILED', 'NO_KEY'].includes(err.code)) throw err
    }
  }
  return false
}

/** La cartella appena ripristinata diventa quella dell'app: il diario si rifà dall'indice, che da adesso porta il nostro `writerId`. */
export async function adoptFolder(repo: Repo, folder: BackupFolder, where: Where, index: FolderIndex, sealed: SealedData | null, half: boolean): Promise<void> {
  const { data, files } = joinIndex(index, sealed)
  const old = await repo.getSetting<FolderJournal | null>('folderJournal', null)
  // Il lucchetto vale solo se qui si è aperto: di uno mai aperto non si sa la password. Prima la chiave: se non si riesce a tenere, la cartella non cambia.
  const lock = neededLock(index) ?? old?.lock ?? null
  if (lock && lock === index.lock) await folder.keepKey(lock.keyId)
  if (where === 'picked') await folder.adopt()
  const journal = newJournal({
    folderId: index.folderId,
    ...(old && { writerId: old.writerId }),
    lock,
    files,
    cleanup: [...index.cleanup, ...(sealed?.cleanup ?? [])],
    sealedData: index.sealedData ?? null,
    plainNotes: data.notes.filter(n => !n.reserved).map(n => n.id),
    sealedNotes: data.notes.filter(n => n.reserved).map(n => n.id),
  })
  await repo.setSetting('folderJournal', journal)
  await repo.setSetting('lastFolderBackupAt', index.exportedAt)
  await replaceIndex(folder, { ...index, writerId: journal.writerId }, half)
}

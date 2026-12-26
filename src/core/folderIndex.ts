/**
 * L'indice della cartella di backup, `SessionTracker.json` (spec Backup §8): i dati dell'app e dove sta il file di ogni scheda. Quello che è
 * riservato non compare: va in una parte a parte, che si scrive cifrata. Funzioni pure: leggere e scrivere i file tocca a ui/folderUpdate.ts.
 */
import { type BackupData, BackupError, checkBackup, FOLDER_APP, SCHEMA_VERSION } from './export/backup'
import { FOLDERS, type FolderFile, type Lock, PARTIAL_SUFFIX, SEALED_FOLDER } from './folderPlan'

export const INDEX = 'SessionTracker.json'
export const PARTIAL = INDEX + PARTIAL_SUFFIX
export const README = 'LEGGIMI.txt'
/** Il file che tiene la cartella fuori dalla Galleria; dentro c'è il folderId, così la si riconosce anche prima del primo indice. */
export const MARK = '.nomedia'
const FORMAT = 1

/** Un file nell'indice. `was`: il percorso di prima, se manca ancora la rinomina: chi legge prova `path`, poi `was`. */
export interface IndexFile extends FolderFile {
  was?: string
}

export interface FolderIndex {
  app: typeof FOLDER_APP
  format: number
  folderId: string
  /** L'installazione che ha scritto per ultima. */
  writerId: string
  exportedAt: number
  /** Un backup normale, senza note e schede riservate. */
  data: BackupData
  files: Record<string, IndexFile>
  /** I file ancora da togliere; con una password stanno nella parte cifrata, perché possono portare il nome di qualcosa di riservato. */
  cleanup: FolderFile[]
  lock?: Lock
  /** Il file con la parte cifrata, se c'è. */
  sealedData?: string
}

/** La parte cifrata. */
export interface SealedData {
  data: Pick<BackupData, 'notes' | 'documents'>
  files: Record<string, IndexFile>
  cleanup: FolderFile[]
}

/** Divide i dati in ciò che si può leggere e ciò che va cifrato (`null` se non c'è niente da cifrare). */
export function splitIndex(
  data: BackupData,
  files: Record<string, IndexFile>,
  cleanup: FolderFile[],
  ids: { folderId: string; writerId: string; lock: Lock | null; sealedData: string | null },
): { index: FolderIndex; sealed: SealedData | null } {
  const { folderId, writerId, lock, sealedData } = ids
  const notes = data.notes.filter(n => n.reserved)
  const documents = data.documents.filter(d => d.reserved)
  const secret = new Set(documents.map(d => d.id))
  if (!lock && notes.length + documents.length > 0) throw new Error('Qualcosa di riservato, e nessuna password')
  const pick = (reserved: boolean) => Object.fromEntries(Object.entries(files).filter(([id]) => secret.has(id) === reserved))
  const hidden = lock !== null && cleanup.length > 0
  const sealed = notes.length + documents.length > 0 || hidden ? { data: { notes, documents }, files: pick(true), cleanup } : null
  return {
    index: {
      app: FOLDER_APP,
      format: FORMAT,
      folderId,
      writerId,
      exportedAt: data.exportedAt,
      data: { ...data, notes: data.notes.filter(n => !n.reserved), documents: data.documents.filter(d => !d.reserved) },
      files: pick(false),
      cleanup: lock ? [] : cleanup,
      ...(lock && { lock }),
      ...(sealed && sealedData !== null && { sealedData }),
    },
    sealed,
  }
}

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)
const PLACES = [...Object.values(FOLDERS), SEALED_FOLDER]

/** Vero per «Leggere/nome»: una delle nostre cartelle e un nome vero, che non porta altrove. */
function goodPath(v: unknown): boolean {
  if (typeof v !== 'string') return false
  const [folder, name, ...rest] = v.split('/')
  return rest.length === 0 && PLACES.includes(folder) && !!name && name !== '.' && name !== '..' && !name.includes('\\')
}

const goodFile = (v: unknown): boolean =>
  isObject(v) && goodPath(v.path) && typeof v.size === 'number' && typeof v.modified === 'number' && typeof v.sha256 === 'string' &&
  (v.keyId === undefined || typeof v.keyId === 'string') && (v.was === undefined || goodPath(v.was))
const goodFiles = (v: unknown): boolean => isObject(v) && Object.values(v).every(goodFile)
const goodCleanup = (v: unknown): boolean => Array.isArray(v) && v.every(goodFile)
const goodLock = (v: unknown): boolean =>
  isObject(v) && typeof v.rounds === 'number' && ['keyId', 'kdf', 'salt', 'iv', 'key'].every(k => typeof v[k] === 'string')

/** 'none': non c'è; 'broken': non si legge, o è a metà; 'newer': di un'app più nuova. */
export type ReadIndex = { kind: 'none' } | { kind: 'broken' } | { kind: 'newer' } | { kind: 'ok'; index: FolderIndex }

/** Legge il testo di un indice (null se il file non c'è). I dati escono com'erano scritti: li aggiorna joinIndex. */
export function readIndex(text: string | null): ReadIndex {
  if (text === null) return { kind: 'none' }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { kind: 'broken' }
  }
  if (!isObject(raw) || raw.app !== FOLDER_APP || typeof raw.format !== 'number') return { kind: 'broken' }
  if (raw.format > FORMAT) return { kind: 'newer' }
  if (isObject(raw.data) && typeof raw.data.schemaVersion === 'number' && raw.data.schemaVersion > SCHEMA_VERSION) return { kind: 'newer' }
  const good =
    typeof raw.folderId === 'string' && typeof raw.writerId === 'string' && typeof raw.exportedAt === 'number' && goodFiles(raw.files) && goodCleanup(raw.cleanup) &&
    (raw.lock === undefined || goodLock(raw.lock)) &&
    (raw.sealedData === undefined || (goodPath(raw.sealedData) && (raw.sealedData as string).startsWith(`${SEALED_FOLDER}/`) && raw.lock !== undefined))
  if (!good) return { kind: 'broken' }
  try {
    checkBackup(raw.data)
  } catch {
    return { kind: 'broken' }
  }
  return { kind: 'ok', index: raw as unknown as FolderIndex }
}

/** Legge la parte cifrata, già aperta. */
export function readSealed(text: string): SealedData {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    raw = null
  }
  const good = isObject(raw) && isObject(raw.data) && Array.isArray(raw.data.notes) && Array.isArray(raw.data.documents) && goodFiles(raw.files) && goodCleanup(raw.cleanup)
  if (!good) throw new BackupError('Il file è danneggiato.')
  return raw as unknown as SealedData
}

/** Riunisce le due parti in un backup solo, aggiornato alla versione di oggi; senza la parte cifrata c'è solo il resto. */
export function joinIndex(index: FolderIndex, sealed: SealedData | null): { data: BackupData; files: Record<string, IndexFile> } {
  const { data } = index
  // Prima si uniscono e poi si aggiornano: alcuni passaggi guardano insieme categorie e schede (core/upgrade.ts).
  const whole = sealed ? { ...data, notes: [...data.notes, ...sealed.data.notes], documents: [...data.documents, ...sealed.data.documents] } : data
  return { data: checkBackup(whole), files: { ...index.files, ...sealed?.files } }
}

/** Il testo di LEGGIMI.txt, per chi apre la cartella senza l'app. */
export function readmeText(): string {
  return [
    'Questa cartella è il backup di SessionTracker.',
    '',
    'I file in Leggere, Immagini, Audio e Video si aprono normalmente e si possono copiare altrove.',
    'Quelli in Riservati sono cifrati: si aprono solo dall\'app, con la password scelta quando sono stati salvati.',
    '',
    'Non rinominare, spostare o cancellare quello che c\'è qui dentro: l\'app aggiorna la cartella da sola.',
    'Per rimettere tutto nell\'app: menù, Backup, Ripristina.',
    '',
    'Formato dei cifrati: Tink AES256-GCM-HKDF a pezzi da 1 MB, con il nome del file come dato associato.',
    'La chiave è in SessionTracker.json, alla voce "lock", chiusa con PBKDF2-HMAC-SHA256 e AES-256-GCM.',
    '',
  ].join('\r\n')
}

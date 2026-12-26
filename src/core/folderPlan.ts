/**
 * Il piano del backup nella cartella (spec Backup §7.2, §7.5, §8): come si chiamano i file, cosa c'è già davvero, cosa copiare, rinominare
 * e togliere, quando chiedere prima di togliere molto, e le scritte della schermata e del menù. Funzioni pure: le operazioni le fa ui/folderUpdate.ts.
 */
import { backupLabel } from './dates'
import { extensionOf, named } from './importText'
import type { Document, DocumentKind } from './model'

/** Un file nella cartella: dove sta, com'era appena scritto, e l'impronta del suo contenuto in chiaro. */
export interface FolderFile {
  path: string
  /** In byte, così com'è nella cartella: un cifrato pesa un po' più dell'originale. */
  size: number
  modified: number
  sha256: string
  /** La chiave con cui è cifrato; non c'è se è in chiaro. */
  keyId?: string
}

/** Un file nell'indice e nel diario. `was`: il percorso di prima, se manca ancora la rinomina: chi legge prova `path`, poi `was`. */
export interface IndexFile extends FolderFile {
  was?: string
}

/** La chiave principale chiusa dalla password: si può mettere nella cartella, senza password non serve a niente. La crea KeyLock.java. */
export interface Lock {
  keyId: string
  kdf: 'PBKDF2-HMAC-SHA256'
  rounds: number
  salt: string
  iv: string
  key: string
}

/** Il diario: cosa l'app ha messo nella cartella. È un'impostazione che resta sul telefono. */
export interface FolderJournal {
  folderId: string
  /** Questa installazione dell'app: se nella cartella ha scritto un'altra, non ci si scrive sopra. */
  writerId: string
  lock: Lock | null
  /** Il lucchetto che si sta mettendo nella cartella mentre si cambia la password. */
  pendingLock?: Lock
  /** Id della scheda → il suo file nella cartella. */
  files: Record<string, IndexFile>
  /** I file che si stanno scrivendo: si segnano prima di crearli, così una copia rimasta da un'interruzione si riconosce e si toglie. */
  copying: FolderFile[]
  /** I file da togliere, appena l'indice non li nomina più. */
  cleanup: FolderFile[]
  /** Il file con i dati riservati, quello nominato dall'ultimo indice. */
  sealedData: string | null
  /** Le note che nell'ultimo indice sono in chiaro: se diventano riservate, sono da proteggere. */
  plainNotes: string[]
  /** Quelle che nell'ultimo indice sono tra i riservati. */
  sealedNotes: string[]
  /** Le schede il cui file non è entrato l'ultima volta: 'gone' se il file non c'è nemmeno nell'app. */
  missed: Record<string, 'gone' | 'failed'>
  /** Vero dall'inizio di un aggiornamento alla sua fine. */
  interrupted: boolean
}

/** Un file com'è adesso nella cartella. */
export type Listed = Pick<FolderFile, 'path' | 'size' | 'modified'>

/** Il file che si sta ancora scrivendo si chiama come quello vero, più questo. */
export const PARTIAL_SUFFIX = '.parziale'
export const FOLDERS: Readonly<Record<DocumentKind, string>> = { pdf: 'Leggere', image: 'Immagini', audio: 'Audio', video: 'Video' }
export const SEALED_FOLDER = 'Riservati'
const STEM_BYTES = 200

/** Due percorsi con la stessa chiave per Android sono lo stesso file: non distingue maiuscole né il modo di scrivere gli accenti. */
export const pathKey = (path: string): string => path.normalize('NFC').toLowerCase()

/** Taglia un testo a `max` byte UTF-8, senza spezzare un carattere. */
function cut(text: string, max: number): string {
  const encoder = new TextEncoder()
  let bytes = 0
  let out = ''
  for (const char of text) {
    bytes += encoder.encode(char).length
    if (bytes > max) break
    out += char
  }
  return out
}

/** Il nome mostrato nell'app, reso valido per un file; «File» se non ne resta niente. */
function stemOf(name: string): string {
  const clean = name.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_').trim().replace(/^\./, '_')
  return cut(clean, STEM_BYTES).replace(/[. ]+$/, '') || 'File'
}

/** Dove andrebbe il file di una scheda in chiaro, diviso in due: tra le due parti va l'eventuale numero. */
function wanted(doc: Document): { head: string; ext: string } {
  return { head: `${FOLDERS[doc.kind]}/${stemOf(doc.name)}`, ext: `.${extensionOf(doc.fileName, 'bin')}` }
}

/** Il percorso di una scheda in chiaro: il suo nome, con « (2)», « (3)»… se è già preso. `taken` contiene chiavi di pathKey. */
export function filePath(doc: Document, taken: ReadonlySet<string>): string {
  const { head, ext } = wanted(doc)
  let path = head + ext
  for (let n = 2; taken.has(pathKey(path)); n++) path = `${head} (${n})${ext}`
  return path
}

/** Un nome a caso per un file cifrato, senza legami con la scheda. */
export function sealedPath(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return `${SEALED_FOLDER}/${[...bytes].map(b => b.toString(16).padStart(2, '0')).join('')}.cifrato`
}

/** Vero se il file si chiama già come la scheda, a meno del numero e delle maiuscole. */
function nameFits(path: string, doc: Document): boolean {
  const { head, ext } = wanted(doc)
  const [key, start, end] = [pathKey(path), pathKey(head), pathKey(ext)]
  if (key === start + end) return true
  return key.startsWith(start) && key.endsWith(end) && /^ \(\d+\)$/.test(key.slice(start.length, key.length - end.length))
}

/**
 * Confronta il diario con quello che c'è davvero. `files`: solo i file al loro posto e della grandezza giusta, gli altri si ricopiano.
 * `leftovers`: le copie rimaste a metà, da togliere. `cleanup`: ciò che era da togliere e c'è ancora; se non c'è più quel nome può essere già di un altro.
 */
export function settle(journal: FolderJournal, listed: Listed[]): { files: Record<string, FolderFile>; leftovers: FolderFile[]; cleanup: FolderFile[] } {
  const byKey = new Map(listed.map(l => [pathKey(l.path), l]))
  const at = (path: string, size: number): Listed | undefined => {
    const found = byKey.get(pathKey(path))
    return found?.size === size ? found : undefined
  }
  const files: Record<string, FolderFile> = {}
  for (const [id, { was, ...file }] of Object.entries(journal.files)) {
    const found = at(file.path, file.size) ?? (was === undefined ? undefined : at(was, file.size))
    if (found) files[id] = { ...file, path: found.path }
  }
  const good = new Set(Object.values(files).map(f => pathKey(f.path)))
  const leftovers: FolderFile[] = []
  for (const file of journal.copying) {
    // La grandezza di un cifrato si sa solo a copia finita, ma il suo nome a caso non può essere di nessun altro.
    // Se il diario lo dà per buono, a quel nome c'è già la copia finita, non un avanzo.
    const whole = good.has(pathKey(file.path)) ? undefined : file.keyId === undefined ? at(file.path, file.size) : byKey.get(pathKey(file.path))
    for (const left of [byKey.get(pathKey(file.path + PARTIAL_SUFFIX)), whole]) if (left) leftovers.push({ ...file, ...left })
  }
  return { files, leftovers, cleanup: journal.cleanup.filter(f => at(f.path, f.size)) }
}

/**
 * I file che un indice nostro nomina e il diario non conosce: succede se torna una copia vecchia della cartella. Vanno tolti, perché possono essere
 * copie in chiaro di qualcosa che adesso è riservato. `named` viene dall'indice, `known` dal diario; si toglie comunque solo ciò che ha la stessa impronta.
 */
export function strangers(named: IndexFile[], known: IndexFile[], listed: Listed[]): FolderFile[] {
  const id = (path: string, sha256: string) => `${sha256} ${pathKey(path)}`
  const spread = (files: IndexFile[]): FolderFile[] => files.flatMap(({ was, ...file }) => (was === undefined ? [file] : [file, { ...file, path: was }]))
  const ours = new Set(spread(known).map(f => id(f.path, f.sha256)))
  const sizes = new Map(listed.map(l => [pathKey(l.path), l.size]))
  return spread(named).filter(f => !ours.has(id(f.path, f.sha256)) && sizes.get(pathKey(f.path)) === f.size)
}

/** Un file da copiare. `replaces`: la sua copia di prima, da togliere quando questa è nell'indice. */
export interface Copy {
  doc: Document
  path: string
  sealed: boolean
  replaces?: FolderFile
}

export interface UpdatePlan {
  copy: Copy[]
  rename: { id: string; from: string; to: string }[]
  /** I file che nessuna scheda usa più. */
  remove: FolderFile[]
}

/**
 * Cosa fare perché la cartella rispecchi le schede (anche quelle nel Cestino). `files` è ciò che c'è già, da settle; `keyId` la chiave in uso.
 * Un nome nuovo evita tutto quello che c'è in `listed`, anche se sta per liberarsi: così due file che si scambiano il nome non si incrociano mai.
 */
export function planUpdate(docs: Document[], files: Record<string, FolderFile>, listed: Listed[], keyId: string | null): UpdatePlan {
  const taken = new Set(listed.map(l => pathKey(l.path)))
  const take = (path: string): string => {
    taken.add(pathKey(path))
    return path
  }
  const plan: UpdatePlan = { copy: [], rename: [], remove: [] }
  for (const doc of docs) {
    const file = files[doc.id] as FolderFile | undefined
    const right = file !== undefined && (doc.reserved ? file.keyId !== undefined && file.keyId === keyId : file.keyId === undefined)
    if (!right) {
      const path = doc.reserved ? sealedPath() : take(filePath(doc, taken))
      plan.copy.push({ doc, path, sealed: doc.reserved, ...(file && { replaces: file }) })
    } else if (!doc.reserved && !nameFits(file.path, doc)) {
      plan.rename.push({ id: doc.id, from: file.path, to: take(filePath(doc, taken)) })
    }
  }
  const ids = new Set(docs.map(d => d.id))
  plan.remove = Object.entries(files).filter(([id]) => !ids.has(id)).map(([, file]) => file)
  return plan
}

/** Quanto manca alla cartella: file nuovi e i loro byte, e cose riservate che lì sono ancora in chiaro. */
export interface FolderCounts {
  fresh: number
  bytes: number
  toProtect: number
}

/** I conti per il menù e la schermata, dal diario: senza guardare la cartella. Un file che non c'è nemmeno nell'app non è nuovo. */
export function folderCounts(docs: Document[], reservedNoteIds: string[], journal: FolderJournal): FolderCounts {
  const there = (d: Document) => journal.files[d.id] !== undefined
  const fresh = docs.filter(d => !there(d) && journal.missed[d.id] !== 'gone')
  const plain = new Set(journal.plainNotes)
  return {
    fresh: fresh.length,
    bytes: fresh.reduce((sum, d) => sum + d.size, 0),
    toProtect: docs.filter(d => d.reserved && there(d) && journal.files[d.id].keyId === undefined).length + reservedNoteIds.filter(id => plain.has(id)).length,
  }
}

/** '12 file nuovi · 1 da proteggere'; '' se non manca niente. */
export function pendingText({ fresh, toProtect }: FolderCounts): string {
  return [fresh > 0 && (fresh === 1 ? '1 file nuovo' : `${fresh} file nuovi`), toProtect > 0 && `${toProtect} da proteggere`].filter(Boolean).join(' · ')
}

/** La scritta del menù quando c'è una cartella; `stale` come per il JSON. */
export function folderLabel(last: number | null, counts: FolderCounts, now: Date): { text: string; stale: boolean } {
  const { text, stale } = backupLabel(last, now)
  return { text: [text, pendingText(counts)].filter(Boolean).join(' · '), stale }
}

/** Dove sta il backup, come lo si legge. `inside`: nella cartella SessionTracker che l'app crea dentro `name`; altrimenti proprio in `name`. */
export const placeText = ({ name, inside }: { name: string; inside: boolean }): string => (inside ? `SessionTracker, in ${name}` : name)

/** I file che non sono entrati, per nome: chi legge può star per cancellare gli originali. */
export function missedText(names: string[]): string {
  return `${names.length === 1 ? '1 file non è' : `${names.length} file non sono`} nel backup: ${named(names, { another: 'un altro', others: 'altri' })}.`
}

/** Un aggiornamento che non è arrivato in fondo; `first`: non ce n'era ancora uno finito. */
export function interruptedText(missing: number, first: boolean): string {
  const left = missing === 0 ? '' : missing === 1 ? ': manca 1 file' : `: mancano ${missing} file`
  return first ? `Backup non finito${left}.` : `Backup interrotto${left}. Quello di prima è ancora buono.`
}

const MANY_FILES = 10
const MANY_ROWS = 10

/** La domanda se l'aggiornamento toglierebbe molto, per esempio dopo aver importato un backup vecchio; null se non serve chiedere. `before`: quante note e task ci sono nella cartella. */
export function bigLoss(lost: { files: number; notes: number; tasks: number }, before: { notes: number; tasks: number }): string | null {
  const rows = lost.notes + lost.tasks
  if (lost.files <= MANY_FILES && !(rows > MANY_ROWS && rows > (before.notes + before.tasks) / 4)) return null
  const parts = [lost.files > 0 && `${lost.files} file`, lost.notes > 0 && `${lost.notes} ${lost.notes === 1 ? 'nota' : 'note'}`, lost.tasks > 0 && `${lost.tasks} task`].filter(Boolean)
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)}`
  return `Dalla cartella verranno ${lost.files > 0 ? 'tolti' : 'tolte'} ${list} che non sono più nell'app.`
}

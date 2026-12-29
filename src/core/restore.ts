/**
 * Unire un backup ai dati che ci sono (spec Backup §7.8): entra ciò che manca, ciò che è diverso si nomina e si sceglie una volta per tutti,
 * e niente di ciò che c'è nell'app sparisce. Le task periodiche hanno in più le regole di restorePeriodics.ts. Funzioni pure: le scrive db/repo.ts (mergeBackup), le spiega il pannello del ripristino.
 */
import type { BackupData } from './export/backup'
import type { Category, CategoryKind, Document, Entry, Note, Task } from './model'
import { noteLabel } from './noteLabel'
import { mergePeriodics, sameContent } from './restorePeriodics'

export type Tables = Pick<BackupData, 'categories' | 'tasks' | 'entries' | 'notes' | 'documents'>
/** Di chi è la versione che vale, dove sono diverse. */
export type Take = 'app' | 'backup'

type Row = { id: string; updatedAt: number; deletedAt: number | null }
const alive = (r: Row): boolean => r.deletedAt === null
const byId = <T extends Row>(rows: T[]): Map<string, T> => new Map(rows.map(r => [r.id, r]))

/** Vero se nell'app non c'è niente da perdere: nessuna task, nota o scheda, nemmeno nel Cestino. Le categorie di partenza non contano. */
export const isEmpty = (app: Tables): boolean => app.tasks.length + app.notes.length + app.documents.length === 0

/** Due nomi di categoria che l'utente legge uguali. */
const sameName = (a: Category, b: Category): boolean => a.kind === b.kind && a.name.trim().toLowerCase() === b.name.trim().toLowerCase()

/** La categoria dell'app che corrisponde a ognuna del backup; null se non ce n'è una viva. */
type CategoryMap = Map<string, string | null>

/**
 * Le categorie: quelle con lo stesso id restano, una nuova che ha un'omonima viva passa a quella, le altre vanno in fondo al loro elenco. Una
 * categoria eliminata non torna. Ad app vuota è il contrario: valgono quelle del backup, con il loro posto, e vanno in fondo quelle dell'app.
 */
function mergeCategories(app: Category[], backup: Category[], empty: boolean): { rows: Category[]; map: CategoryMap } {
  const mine = byId(app)
  const map: CategoryMap = new Map()
  const replaced = new Set<string>()
  const added: Category[] = []
  for (const b of [...backup].sort((x, y) => x.order - y.order)) {
    const same = mine.get(b.id)
    if (same && alive(same)) {
      map.set(b.id, b.id)
      continue
    }
    const namesake = app.find(c => alive(c) && sameName(c, b))
    if (same || !alive(b) || (namesake && !empty)) {
      map.set(b.id, namesake?.id ?? null)
      continue
    }
    if (namesake) replaced.add(namesake.id)
    map.set(b.id, b.id)
    added.push(b)
  }
  const kept = app.filter(c => !replaced.has(c.id))
  return { rows: empty ? [...added, ...lineUp(kept, added)] : [...kept, ...lineUp(added, kept)], map }
}

/** Mette `rows` in fondo agli elenchi di `before`, tipo per tipo, nell'ordine in cui sono. */
function lineUp(rows: Category[], before: Category[]): Category[] {
  const next = new Map<CategoryKind, number>()
  for (const c of before) if (alive(c)) next.set(c.kind, Math.max(next.get(c.kind) ?? 0, c.order + 1))
  return rows.map(c => {
    const start = next.get(c.kind)
    if (start === undefined || !alive(c)) return c
    next.set(c.kind, start + 1)
    return c.order === start ? c : { ...c, order: start }
  })
}

/** I campi che l'utente vede, com'erano nel backup: se cambierebbero qualcosa, la riga è diversa. */
const VISIBLE = {
  category: (b: Category) => ({ name: b.name, colorIndex: b.colorIndex, shape: b.shape }),
  task: (b: Task, _: Task, categoryId: string | null) => ({ title: b.title, categoryId, due: b.due, important: b.important }),
  entry: (b: Entry, mine: Entry) => ({ done: b.done, doneAt: b.done === mine.done ? mine.doneAt : b.doneAt }),
  // Ciò che sul telefono è riservato lo resta: è già qui, e si aprirebbe senza impronta.
  note: (b: Note, mine: Note, categoryId: string | null) => ({ title: b.title, text: b.text, categoryId, reserved: mine.reserved || b.reserved }),
  document: (b: Document, mine: Document, categoryId: string | null) => ({ name: b.name, categoryId, reserved: mine.reserved || b.reserved }),
}

/** La riga dell'app con ciò che si vede preso dal backup; la stessa riga, identica, se non cambia niente o se è nel Cestino. */
function taken<T extends Row>(mine: T, b: T | undefined, visible: (b: T, mine: T, categoryId: string | null) => Partial<T>, map: CategoryMap, now: number): T {
  if (!b || !alive(mine)) return mine
  const categoryId = (b as { categoryId?: string | null }).categoryId ?? null
  const fields = visible(b, mine, categoryId && (map.get(categoryId) ?? null))
  const changed = (Object.keys(fields) as (keyof T)[]).some(k => fields[k] !== mine[k])
  return changed ? { ...mine, ...fields, updatedAt: now } : mine
}

/** Le righe di una tabella: quelle dell'app, con la versione scelta, e in coda quelle che mancano, che nel Cestino ripartono da 30 giorni interi. */
function mergeRows<T extends Row & { categoryId: string | null }>(app: T[], backup: T[], visible: (b: T, mine: T, categoryId: string | null) => Partial<T>, map: CategoryMap, take: Take, now: number): T[] {
  const theirs = byId(backup)
  const mine = byId(app)
  return [
    ...app.map(row => (take === 'backup' ? taken(row, theirs.get(row.id), visible, map, now) : row)),
    ...backup.filter(b => !mine.has(b.id)).map(b => ({ ...b, categoryId: b.categoryId && (map.get(b.categoryId) ?? null), deletedAt: b.deletedAt === null ? null : now })),
  ]
}

/** Le voci dei giorni che mancano. */
function missingEntries(app: Tables, backup: Tables, now: number): Entry[] {
  const mine = byId(app.entries)
  const [myTasks, theirTasks] = [byId(app.tasks), byId(backup.tasks)]
  const place = (e: Entry) => `${e.taskId} ${e.date}`
  const occupied = new Set(app.entries.filter(alive).map(place))
  /** Il primo posto libero dei giorni che nell'app hanno già qualcosa. */
  const next = new Map<string, number>()
  for (const e of app.entries) if (alive(e)) next.set(e.date, Math.max(next.get(e.date) ?? 0, e.position + 1))
  const out: Entry[] = []
  for (const e of [...backup.entries].sort((a, b) => a.position - b.position)) {
    const myTask = myTasks.get(e.taskId)
    const theirTask = theirTasks.get(e.taskId)
    if (mine.has(e.id) || occupied.has(place(e)) || (myTask ? !alive(myTask) : !theirTask)) continue
    // Le voci eliminate che il Cestino non mostra sono avanzi di azioni passate: con la data di oggi si risveglierebbero con la loro task.
    const inTrash = e.trashedAsDay === true || (!myTask && e.deletedAt === theirTask?.deletedAt)
    if (!alive(e) && !inTrash) continue
    const position = alive(e) ? next.get(e.date) : undefined
    if (position !== undefined) next.set(e.date, position + 1)
    out.push({ ...e, deletedAt: alive(e) ? null : now, position: position ?? e.position })
  }
  return out
}

/** Tutto ciò che deve esserci alla fine. Le righe che non cambiano sono proprio quelle di `app`, così chi scrive le riconosce. */
export function merge(app: Tables, backup: Tables, take: Take, now: number): Tables {
  const { rows, map } = mergeCategories(app.categories, backup.categories, isEmpty(app))
  const theirCategories = byId(backup.categories)
  const theirEntries = byId(backup.entries)
  const mine = new Set(app.categories)
  const tasks = mergeRows(app.tasks, backup.tasks, VISIBLE.task, map, take, now)
  const liveTasks = new Set(tasks.filter(alive).map(t => t.id))
  const entries = [
    ...app.entries.map(e => (take === 'backup' && liveTasks.has(e.taskId) ? taken(e, theirEntries.get(e.id), VISIBLE.entry, map, now) : e)),
    ...missingEntries(app, backup, now),
  ]
  return {
    ...mergePeriodics(app, backup, { tasks, entries }, take, now),
    categories: take === 'backup' ? rows.map(c => (mine.has(c) ? taken(c, theirCategories.get(c.id), VISIBLE.category, map, now) : c)) : rows,
    notes: mergeRows(app.notes, backup.notes, VISIBLE.note, map, take, now),
    documents: mergeRows<Document>(app.documents, backup.documents, VISIBLE.document as (b: Document, mine: Document, categoryId: string | null) => Partial<Document>, map, take, now),
  }
}

/**
 * Cosa succederebbe: quante cose mancano all'app, e i nomi (quelli dell'app) di quelle che cambiano secondo la versione che si sceglie.
 * Una periodica e le sue volte sono una cosa sola. `now` è il momento dell'unione.
 */
export function compare(app: Tables, backup: Tables, now = Date.now()): { missing: { notes: number; tasks: number; documents: number }; differ: string[] } {
  const after = merge(app, backup, 'backup', now)
  const keeping = merge(app, backup, 'app', now)
  /** Le righe dell'app che con una scelta sono diverse dall'altra, o che con una sola delle due restano. */
  const changed = <T extends Row>(before: T[], a: T[], b: T[]): T[] => {
    const [mine, theirs] = [byId(a), byId(b)]
    return before.filter(r => {
      const [x, y] = [mine.get(r.id), theirs.get(r.id)]
      return x && y ? !sameContent(x, y) : x !== y
    })
  }
  /** La periodica di una volta, se c'è; altrimenti la task stessa. */
  const owners = new Map([...app.tasks, ...after.tasks].map(t => [t.id, t.periodicId]))
  const rows = new Set([...app.tasks, ...after.tasks].map(t => t.id))
  const owner = (id: string): string => {
    const periodicId = owners.get(id)
    return periodicId && rows.has(periodicId) ? periodicId : id
  }
  const tasks = new Set([...changed(app.tasks, keeping.tasks, after.tasks).map(t => owner(t.id)), ...changed(app.entries, keeping.entries, after.entries).map(e => owner(e.taskId))])
  const known = byId(app.tasks)
  // Ad app vuota le categorie si rimettono come nel backup: non c'è niente da scegliere.
  const categories = isEmpty(app) ? [] : changed(app.categories, keeping.categories, after.categories)
  return {
    missing: { notes: after.notes.length - app.notes.length, tasks: after.tasks.filter(t => !known.has(t.id) && owner(t.id) === t.id).length, documents: after.documents.length - app.documents.length },
    differ: [
      ...categories.map(c => c.name),
      ...app.tasks.filter(t => tasks.has(t.id)).map(t => t.title),
      ...changed(app.notes, keeping.notes, after.notes).map(noteLabel),
      ...changed(app.documents, keeping.documents, after.documents).map(d => d.name),
    ],
  }
}

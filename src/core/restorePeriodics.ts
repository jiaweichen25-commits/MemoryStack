/**
 * Le task periodiche quando si unisce un backup (spec task periodici §8). `core/restore.ts` ha già unito task e voci come per ogni altra
 * task; qui si rimettono d'accordo la periodica e le sue volte:
 * - a parità di ripetizione vale il lato andato più avanti, e una volta fatta da una parte resta fatta, qualunque versione si scelga;
 * - se la ripetizione è diversa, la versione scelta porta con sé anche scadenza e ultima volta;
 * - una volta che manca, di una periodica che c'è già, entra solo come storico;
 * - alla fine c'è al massimo una volta in corso, e nessuna voce sulla riga della periodica.
 * Funzioni pure. Le righe che non cambiano restano quelle dell'app, le stesse.
 */
import { type DateKey, todayKey } from './dates'
import type { Entry, Task } from './model'
import { sameRepeat } from './repeat'

export interface Rows {
  tasks: Task[]
  entries: Entry[]
}

type Row = { id: string; updatedAt: number; deletedAt: number | null }
const alive = (r: Row): boolean => r.deletedAt === null
const isPeriodic = (t: Task | undefined): t is Task => t !== undefined && alive(t) && t.repeat !== null

/** Vero se le due righe sono uguali in tutto, tranne l'ora dell'ultima modifica. */
export const sameContent = <T extends Row>(a: T, b: T): boolean => a === b || JSON.stringify({ ...a, updatedAt: 0 }) === JSON.stringify({ ...b, updatedAt: 0 })

/** La data più recente delle due. */
const latest = (a: DateKey | null, b: DateKey | null): DateKey | null => ((a ?? '') >= (b ?? '') ? a : b)

export function mergePeriodics(app: Rows, backup: Rows, merged: Rows, take: 'app' | 'backup', now: number): Rows {
  if (![...app.tasks, ...backup.tasks].some(t => t.repeat || t.periodicId)) return merged
  const today = todayKey(new Date(now))
  const mine = new Map(app.tasks.map(t => [t.id, t]))
  const theirs = new Map(backup.tasks.map(t => [t.id, t]))
  const tasks = new Map(merged.tasks.map(t => [t.id, t]))
  const entries = new Map(merged.entries.map(e => [e.id, e]))

  /** Gli id delle voci di ogni task: con anni di storico cercarle ogni volta tra tutte sarebbe lento. */
  const index = new Map<string, Set<string>>()
  const place = (e: Entry): void => void (index.get(e.taskId) ?? index.set(e.taskId, new Set()).get(e.taskId)!).add(e.id)
  merged.entries.forEach(place)
  const entriesOf = (taskId: string): Entry[] => [...(index.get(taskId) ?? [])].flatMap(id => entries.get(id) ?? [])
  /** Le voci non eliminate di una task, dalla più recente. */
  const liveOf = (taskId: string): Entry[] => entriesOf(taskId).filter(alive).sort((a, b) => b.date.localeCompare(a.date))
  const isOpen = (t: Task): boolean => liveOf(t.id)[0]?.done === false
  const setTask = (t: Task, fields: Partial<Task>): void => void tasks.set(t.id, { ...t, ...fields, updatedAt: now })
  const setEntry = (e: Entry, fields: Partial<Entry>): void => {
    const next = { ...e, ...fields, updatedAt: now }
    index.get(e.taskId)?.delete(e.id)
    entries.set(e.id, next)
    place(next)
  }
  const drop = (list: Entry[]): void => list.forEach(e => setEntry(e, { deletedAt: now }))
  /** Una volta non è più da fare: restano i suoi giorni passati. */
  const leave = (t: Task): void => {
    drop(liveOf(t.id).filter(e => !e.done && e.date >= today))
    setTask(t, { location: 'past' })
  }

  /** Le due parti hanno la stessa periodica: vale quella andata più avanti. */
  const advances = (periodicId: string): boolean => {
    const [a, b] = [mine.get(periodicId), theirs.get(periodicId)]
    return isPeriodic(a) && !!b?.repeat && sameRepeat(a.repeat!, b.repeat)
  }

  // 1. Le righe che ci sono da tutte e due le parti.
  /** Le volte il cui avanzamento si unisce: fatta da una parte vuol dire fatta. */
  const joined = new Set<string>()
  /** Le task che nell'app sono volte e nel backup no: restano dell'app, voci comprese. */
  const kept = new Set<string>()
  /** Le volte di una periodica che nell'app è nel Cestino o cancellata: non tornano da fare, e ciò che è fatto da una parte resta fatto. */
  const history = new Set<string>()
  for (const a of app.tasks) {
    const b = theirs.get(a.id)
    const row = tasks.get(a.id)
    if (!b || !row || !alive(a) || !(a.repeat || b.repeat || a.periodicId || b.periodicId)) continue
    if (a.repeat || b.repeat) {
      if (advances(a.id)) {
        const ahead = (b.due ?? '') > (a.due ?? '') ? b : a
        tasks.set(a.id, { ...row, due: ahead.due, repeat: ahead.repeat, lastDone: latest(a.lastDone, b.lastDone) })
      } else tasks.set(a.id, take === 'app' ? a : { ...row, repeat: b.repeat, location: b.location, due: b.due, lastDone: b.lastDone })
    } else if (a.periodicId === null && tasks.has(b.periodicId!) && !mine.has(b.periodicId!)) {
      // Diventata periodica solo nel backup: la periodica è una riga che manca, e questa è una sua volta.
      joined.add(a.id)
      tasks.set(a.id, { ...row, periodicId: b.periodicId, due: b.due, location: b.location, lastDone: b.lastDone })
    } else if (a.periodicId === null || a.periodicId !== b.periodicId) {
      // Periodica solo nell'app: la sua periodica è lì, e resta tutto com'è.
      kept.add(a.id)
      tasks.set(a.id, a)
    } else if (!mine.has(a.periodicId) || !alive(mine.get(a.periodicId)!)) {
      history.add(a.id)
      tasks.set(a.id, { ...row, due: a.due })
    } else if (advances(a.periodicId)) {
      joined.add(a.id)
      tasks.set(a.id, { ...row, due: latest(a.due, b.due) })
    } else if (take === 'backup' && theirs.has(a.periodicId)) {
      tasks.set(a.id, { ...row, due: b.due, location: b.location, lastDone: b.lastDone })
    }
  }

  // 2. Le voci di quelle volte. Dopo una spunta le copie da fare dei giorni dopo non servono più, come quando si spunta nell'app.
  const myEntries = new Map(app.entries.map(e => [e.id, e]))
  const theirEntries = new Map(backup.entries.map(e => [e.id, e]))
  const theirDays = new Map(backup.entries.filter(alive).map(e => [`${e.taskId} ${e.date}`, e]))
  /** Le volte che dall'unione hanno preso una spunta o una voce. */
  const touched = new Set<string>()
  for (const e of [...entries.values()]) {
    if (!alive(e)) continue
    const a = myEntries.get(e.id)
    if (kept.has(e.taskId) || history.has(e.taskId)) {
      if (!a) touched.add(e.taskId)
      else if (kept.has(e.taskId) || a.done) entries.set(e.id, a)
      continue
    }
    if (!joined.has(e.taskId)) continue
    const b = theirDays.get(`${e.taskId} ${e.date}`) ?? theirEntries.get(e.id)
    if (!a) touched.add(e.taskId)
    else if (a.done || !b?.done || !alive(b)) entries.set(e.id, a)
    else {
      touched.add(e.taskId)
      setEntry(a, { done: true, doneAt: b.doneAt })
    }
  }
  const dropAfterDone = (taskId: string): void => {
    const live = liveOf(taskId)
    const last = live.find(e => e.done)
    if (last) drop(live.filter(e => !e.done && e.date > last.date))
  }
  touched.forEach(dropAfterDone)

  // 3. Le volte che mancavano, di una periodica che nell'app c'è già: solo storico, e solo se hanno almeno un giorno.
  const historic = [...tasks.values()].filter(t => !mine.has(t.id) && t.periodicId !== null && mine.has(t.periodicId))
  for (const t of historic) if (isOpen(t)) leave(t)

  // 4. La riga di una periodica non ha voci sue: se le aveva come task normale, passano a una sua volta.
  for (const p of [...tasks.values()].filter(isPeriodic)) {
    const own = entriesOf(p.id)
    if (!own.some(alive)) continue
    const known = own.map(e => theirEntries.get(e.id)?.taskId).find(id => id !== undefined && id !== p.id && tasks.get(id)?.periodicId === p.id)
    const turn: Task = (known && tasks.get(known)) || { ...p, id: crypto.randomUUID(), createdAt: now, deletedAt: null, repeat: null, periodicId: p.id, lastDone: null, remindedDue: null, remindedAt: null }
    setTask(turn, { location: 'day' })
    const days = new Set(liveOf(turn.id).map(e => e.date))
    for (const e of own) setEntry(e, days.has(e.date) && alive(e) ? { taskId: turn.id, deletedAt: now } : { taskId: turn.id })
    dropAfterDone(turn.id)
  }

  // 5. Al massimo una volta in corso: quella con la scadenza della periodica.
  const openTurns = (periodicId: string): Task[] => [...tasks.values()].filter(t => t.periodicId === periodicId && alive(t) && t.location === 'day' && isOpen(t))
  for (const p of [...tasks.values()].filter(isPeriodic)) {
    const open = openTurns(p.id)
    const kept = open.find(t => t.due === p.due)
    for (const t of open) if (t !== kept) leave(t)
  }

  // 6. Una periodica che non lo è più torna una task sola, con i giorni della volta in corso; se non ne ha, aspetta in Più avanti.
  for (const a of app.tasks) {
    const p = tasks.get(a.id)
    if (!p || p === a || !alive(p) || p.repeat || !(a.repeat || theirs.get(a.id)?.repeat)) continue
    const [turn, ...others] = openTurns(p.id)
    others.forEach(leave)
    if (turn) {
      const days = new Set(liveOf(p.id).map(e => e.date))
      for (const e of entriesOf(turn.id)) setEntry(e, days.has(e.date) && alive(e) ? { taskId: p.id, deletedAt: now } : { taskId: p.id })
      tasks.delete(turn.id)
    }
    setTask(p, { location: liveOf(p.id).length > 0 ? 'day' : 'later' })
  }

  // 7. Le volte arrivate e rimaste senza nessun giorno non entrano.
  for (const t of historic) {
    const all = entriesOf(t.id)
    if (all.some(e => alive(e) || e.trashedAsDay)) continue
    tasks.delete(t.id)
    for (const e of all) if (!myEntries.has(e.id)) entries.delete(e.id)
  }

  /** La riga dell'app, proprio lei, se alla fine non è cambiato niente. */
  const settled = <T extends Row>(rows: Map<string, T>, before: Map<string, T>): T[] =>
    [...rows.values()].map(r => {
      const old = before.get(r.id)
      if (!old) return r
      return sameContent(old, r) ? old : { ...r, updatedAt: now }
    })
  return { tasks: settled(tasks, mine), entries: settled(entries, myEntries) }
}

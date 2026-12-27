/**
 * Le date delle task periodiche (spec task periodici §7.4 e §9): la data dopo, la scadenza da mostrare, le prossime per gli avvisi.
 * Si contano giorni di calendario, mai millisecondi, così l'ora legale non sposta niente. Mesi e anni si fermano a fine mese e
 * ripartono dal giorno voluto (`day`): la mensile del 31 va al 28 febbraio e poi al 31 marzo.
 * Funzioni pure: le usano db/periodics.ts, core/reminders.ts, gli export e l'interfaccia.
 */
import { addDays, type DateKey, fromKey, toKey } from './dates'
import type { Repeat } from './model'

/** La ripetizione come la sceglie l'utente: il giorno del mese voluto si ricava dalla scadenza (withDay). */
export type RepeatChoice = Omit<Repeat, 'day'>

const dayOf = (k: DateKey): number => fromKey(k).getDate()
/** L'ultimo giorno del mese di `d`. */
const lastDayOf = (year: number, month: number): number => new Date(year, month + 1, 0).getDate()

/** La data `times` intervalli dopo `due`. */
export function step(due: DateKey, repeat: Repeat, times: number): DateKey {
  const n = repeat.every * times
  if (repeat.unit === 'day') return addDays(due, n)
  if (repeat.unit === 'week') return addDays(due, 7 * n)
  if (n === 0) return due
  const d = fromKey(due)
  const month = d.getMonth() + (repeat.unit === 'year' ? 12 * n : n)
  return toKey(new Date(d.getFullYear(), month, Math.min(repeat.day, lastDayOf(d.getFullYear(), month))))
}

/** Quanti intervalli servono perché la data superi `limit` (o lo raggiunga, con `orEqual`); 0 se `due` lo fa già. */
function stepsPast(due: DateKey, repeat: Repeat, limit: DateKey, orEqual: boolean): number {
  let times = 0
  for (let k = due; orEqual ? k < limit : k <= limit; k = step(due, repeat, times)) times++
  return times
}

/** La scadenza da mostrare: l'ultima data della serie già arrivata, o `due` se è futura. Contando dal completamento è sempre `due`. */
export function currentDue(t: { due: DateKey | null; repeat: Repeat | null }, today: DateKey): DateKey | null {
  if (!t.due || !t.repeat || t.repeat.from === 'done' || t.due >= today) return t.due
  return step(t.due, t.repeat, stepsPast(t.due, t.repeat, today, false) - 1)
}

/**
 * La data dopo. Dalla scadenza: la prima della serie che viene dopo sia `due` sia il giorno in cui è fatta.
 * Dal completamento: il giorno in cui è fatta più un intervallo.
 */
export function nextDue(due: DateKey, repeat: Repeat, doneOn: DateKey): DateKey {
  if (repeat.from === 'done') return step(doneOn, { ...repeat, day: dayOf(doneOn) }, 1)
  return step(due, repeat, Math.max(1, stepsPast(due, repeat, doneOn, false)))
}

/** Le prossime `n` scadenze da `from` compreso. Contando dal completamento c'è al massimo quella da fare. */
export function upcomingDues(due: DateKey, repeat: Repeat, from: DateKey, n: number): DateKey[] {
  if (repeat.from === 'done') return due >= from ? [due] : []
  const first = stepsPast(due, repeat, from, true)
  return Array.from({ length: n }, (_, i) => step(due, repeat, first + i))
}

/**
 * La ripetizione da salvare per una scadenza `due`. Il giorno del mese voluto è quello di `due`; resta quello di prima
 * (`before`: la periodica com'era e la scadenza che si leggeva) se la data non è cambiata ed è solo il fine mese di un giorno più alto.
 */
export function withDay(choice: RepeatChoice, due: DateKey, before: { repeat: Repeat; due: DateKey } | null): Repeat {
  const { every, unit, from } = choice
  const d = fromKey(due)
  const day = d.getDate()
  const monthly = before?.repeat.unit === 'month' || before?.repeat.unit === 'year'
  const keep = before && monthly && before.due === due && before.repeat.day > day && day === lastDayOf(d.getFullYear(), d.getMonth())
  return { every, unit, from, day: keep ? before.repeat.day : day }
}

/** Vero se per l'utente sono la stessa ripetizione; il giorno del mese non conta. */
export const sameRepeat = (a: RepeatChoice, b: RepeatChoice): boolean => a.every === b.every && a.unit === b.unit && a.from === b.from

const ONE = { day: 'Ogni giorno', week: 'Ogni settimana', month: 'Ogni mese', year: 'Ogni anno' }
const MANY = { day: 'giorni', week: 'settimane', month: 'mesi', year: 'anni' }

/** 'Ogni mese', 'Ogni 2 settimane'. */
export const repeatLabel = ({ every, unit }: RepeatChoice): string => (every === 1 ? ONE[unit] : `Ogni ${every} ${MANY[unit]}`)

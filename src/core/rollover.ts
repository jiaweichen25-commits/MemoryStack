/**
 * Il riporto: quali task non fatte passano dall'ultimo giorno registrato a oggi, e quali copie riportate sono di troppo quando la task
 * era già fatta. Solo logica, senza database: la usano db/repo.ts e db/periodics.ts.
 */
import type { DateKey } from './dates'
import type { Entry } from './model'

/**
 * Quali task dell'ultimo giorno registrato passano a oggi, nell'ordine della lista.
 * Una task passa se è ancora da fare, sta ancora nelle liste dei giorni e non è già in oggi.
 * `lastDayOpen` riceve tutte le voci di quel giorno: le fatte le scarta il filtro qui sotto.
 */
export function planRollover(
  lastDayOpen: Entry[],
  todayEntries: Entry[],
  liveDayTaskIds: ReadonlySet<string>,
): Array<{ taskId: string; since: DateKey }> {
  const alreadyToday = new Set(todayEntries.map(e => e.taskId))
  return lastDayOpen
    .filter(e => !e.done && liveDayTaskIds.has(e.taskId) && !alreadyToday.has(e.taskId))
    .sort((a, b) => a.position - b.position)
    .map(e => ({ taskId: e.taskId, since: e.since }))
}

/**
 * Le voci di troppo quando una task risulta già fatta in un giorno prima (fatta ieri, ma spuntata oggi per sbaglio): le copie da fare che
 * vengono dopo quella spunta. `entries` sono le voci della task dalla più recente, già senza la spunta appena tolta; `since` è il giorno in
 * cui la voce toccata era comparsa. Una spunta più vecchia di `since` non conta: la task è stata riportata in oggi per rifarla.
 */
export function surplusCopies(entries: Entry[], since: DateKey): Entry[] {
  const kept = entries.findIndex(e => e.done)
  return kept > 0 && entries[kept].date >= since ? entries.slice(0, kept) : []
}

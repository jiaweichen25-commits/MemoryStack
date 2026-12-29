/**
 * Le righe di testo comuni a CSV e PDF: giornate, "Più avanti" e note (solo nel PDF, senza le riservate), senza i dati eliminati.
 * Le usano csv.ts e pdf.ts.
 */
import { type DateKey, toKey } from '../dates'
import type { Entry, Task } from '../model'
import { currentDue } from '../repeat'
import type { BackupData } from './backup'

/** '2026-12-09' → '09/12/2026', la forma che i fogli di calcolo italiani leggono come data. */
export const italianDate = (k: string | null) => (k ? k.split('-').reverse().join('/') : '')

const alive = <T extends { deletedAt: number | null }>(r: T) => r.deletedAt === null

/** Categorie e task non eliminate, da cercare per id; categoryName dà '' se la task non ha una categoria viva. */
function lookups(data: BackupData) {
  const categories = new Map(data.categories.filter(alive).map(c => [c.id, c.name]))
  const tasks = new Map(data.tasks.filter(alive).map(t => [t.id, t]))
  const categoryName = (t: Task) => (t.categoryId && categories.get(t.categoryId)) || ''
  return { tasks, categoryName }
}

/**
 * [Giorno, Task, Categoria, Scadenza, Stato]: dal giorno più recente, le da fare prima delle fatte, niente di eliminato.
 * La volta in corso di una periodica ha la scadenza che si legge nell'app; una già fatta o tolta ha la sua.
 */
export function dayRows(data: BackupData, today: DateKey): string[][] {
  const { tasks, categoryName } = lookups(data)
  /** La voce più recente di ogni task: se è da fare, quella è una volta in corso. */
  const latest = new Map<string, Entry>()
  for (const e of data.entries) if (alive(e) && e.date > (latest.get(e.taskId)?.date ?? '')) latest.set(e.taskId, e)
  const dueOf = (t: Task): DateKey | null => {
    const periodic = t.periodicId === null || t.location !== 'day' || latest.get(t.id)?.done ? undefined : tasks.get(t.periodicId)
    return periodic?.repeat ? currentDue(periodic, today) : t.due
  }
  return data.entries
    .filter(e => alive(e) && tasks.has(e.taskId))
    .sort((a, b) => b.date.localeCompare(a.date) || Number(a.done) - Number(b.done) || a.position - b.position)
    .map(e => {
      const t = tasks.get(e.taskId) as Task
      return [italianDate(e.date), t.title, categoryName(t), italianDate(dueOf(t)), e.done ? 'fatta' : 'da fare']
    })
}

/** [Task, Categoria, Scadenza] delle task che aspettano in "Più avanti". */
export function laterRows(data: BackupData, today: DateKey): string[][] {
  const { tasks, categoryName } = lookups(data)
  return [...tasks.values()].filter(t => t.location === 'later').map(t => [t.title, categoryName(t), italianDate(currentDue(t, today))])
}

/** [Data, Titolo, Categoria, Nota], dalla più recente; niente note eliminate né riservate (il loro testo non esce dall'app, se non nel backup). */
export function noteRows(data: BackupData): string[][] {
  const categories = new Map(data.categories.filter(alive).map(c => [c.id, c.name]))
  return data.notes
    .filter(n => alive(n) && !n.reserved)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(n => [italianDate(toKey(new Date(n.createdAt))), n.title, (n.categoryId && categories.get(n.categoryId)) || '', n.text])
}

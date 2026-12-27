/**
 * Strumenti per i test delle task periodiche: un repository con il giorno che il test sposta, le righe di una giornata,
 * la fotografia del database per gli «Annulla», e le tre regole che valgono sempre (spec task periodici §10).
 */
import type { DateKey } from '../../src/core/dates'
import type { Task } from '../../src/core/model'
import type { RepeatChoice } from '../../src/core/repeat'
import type { Repo } from '../../src/db/repo'
import type { SessionDb } from '../../src/db/schema'
import { freshRepo } from './helpers'

export const DAILY: RepeatChoice = { every: 1, unit: 'day', from: 'due' }
export const WEEKLY: RepeatChoice = { every: 1, unit: 'week', from: 'due' }
export const MONTHLY: RepeatChoice = { every: 1, unit: 'month', from: 'due' }

/** Un database vuoto fermo alle 10 del giorno `start` (di base martedì 5 gennaio 2027); `go` va a un altro giorno e apre l'app. */
export async function world(start: DateKey = '2027-01-05') {
  let time = `${start}T10:00:00`
  const { db, repo } = await freshRepo(() => new Date(time))
  return {
    db,
    repo,
    go: async (day: DateKey, hour = '10:00'): Promise<void> => {
      time = `${day}T${hour}:00`
      await repo.runRollover()
    },
    /** Cambia solo l'orologio, senza aprire l'app. */
    clock: (day: DateKey, hour = '10:00'): void => {
      time = `${day}T${hour}:00`
    },
    /** Una periodica nuova, di base mensile con scadenza oggi. */
    make: async (over: { title?: string; due?: DateKey; repeat?: RepeatChoice; important?: boolean; categoryId?: string | null } = {}): Promise<Task> =>
      (await repo.addPeriodic({ title: 'Palestra', categoryId: null, due: start, important: false, repeat: MONTHLY, ...over })).task,
  }
}

/** Le righe di un giorno: '☐ titolo' da fare, '☑ titolo' fatte. */
export const day = async (repo: Repo, date: DateKey): Promise<string[]> => (await repo.dayEntries(date)).map(e => `${e.done ? '☑' : '☐'} ${e.task.title}`)

/** La voce di un giorno con quel titolo. */
export async function entryOf(repo: Repo, date: DateKey, title = 'Palestra') {
  const found = (await repo.dayEntries(date)).find(e => e.task.title === title)
  if (!found) throw new Error(`Nessuna voce «${title}» il ${date}`)
  return found
}

/** Tutte le righe di task e voci, in ordine: per confrontare prima e dopo un «Annulla». */
export const photo = async (db: SessionDb) => ({ tasks: await db.tasks.orderBy('id').toArray(), entries: await db.entries.orderBy('id').toArray() })

/** Cosa non va: due volte in corso, una periodica scaduta senza la sua volta in oggi, due scadenze diverse, una voce sulla periodica. */
export async function faults(db: SessionDb, today: DateKey): Promise<string[]> {
  const tasks = await db.tasks.toArray()
  const entries = (await db.entries.toArray()).filter(e => e.deletedAt === null)
  const out: string[] = []
  for (const p of tasks.filter(t => t.repeat && t.deletedAt === null)) {
    const turns = tasks.filter(t => t.periodicId === p.id && t.deletedAt === null && t.location === 'day' && entries.some(e => e.taskId === t.id))
    const open = turns.filter(t => !entries.filter(e => e.taskId === t.id).sort((a, b) => b.date.localeCompare(a.date))[0].done)
    const now = open.filter(t => entries.some(e => e.taskId === t.id && e.date >= today && !e.done))
    if (open.length > 1) out.push(`${p.title}: ${open.length} volte in corso`)
    if ((p.due ?? '9') <= today && now.length === 0) out.push(`${p.title}: scaduta il ${p.due} e non in oggi`)
    if (open.length === 1 && open[0].due !== p.due) out.push(`${p.title}: ${p.due} e ${open[0].due}`)
    if (entries.some(e => e.taskId === p.id)) out.push(`${p.title}: voci sulla periodica`)
  }
  return out
}

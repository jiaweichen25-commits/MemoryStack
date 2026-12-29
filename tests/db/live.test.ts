/**
 * Le letture dal vivo della Giornata e di Più avanti: con più periodiche insieme, cambiare una qualunque delle righe lette fa rileggere.
 * Dexie segue solo le letture di cui non perde il filo: quelle annidate in più funzioni async, una riga alla volta, dopo la prima non le vede.
 */
import { liveQuery } from 'dexie'
import type { Repo } from '../../src/db/repo'
import { DAILY, WEEKLY, world } from './periodicHelpers'

const TODAY = '2027-01-05'
const readings: Array<[string, (repo: Repo) => Promise<unknown>]> = [
  ['Giornata', repo => Promise.all(['2027-01-03', '2027-01-04', TODAY].map(d => repo.dayEntries(d)))],
  ['Più avanti', async repo => [await repo.laterTasks(), await repo.periodicsInDay(), await repo.categories('task')]],
]

test.each(readings)('%s: ogni periodica, volta e voce letta è seguita', async (_name, read) => {
  const w = await world(TODAY)
  for (let i = 0; i < 4; i++) await w.make({ title: `P${i}`, repeat: DAILY })
  let times = 0
  const sub = liveQuery(() => read(w.repo)).subscribe(() => times++)
  await vi.waitFor(() => expect(times).toBe(1))
  const missed: string[] = []
  const follows = async (what: string, write: () => Promise<unknown>) => {
    const before = times
    await write()
    await vi.waitFor(() => expect(times).toBeGreaterThan(before), 1000).catch(() => missed.push(what))
  }
  for (const t of await w.db.tasks.toArray()) await follows(`${t.periodicId ? 'volta' : 'periodica'} ${t.title}`, () => w.db.tasks.update(t.id, { updatedAt: 1 }))
  for (const e of await w.db.entries.toArray()) await follows('voce', () => w.db.entries.update(e.id, { updatedAt: 1 }))
  sub.unsubscribe()
  expect(missed).toEqual([])
})

test('ripetizione cambiata a ognuna di più periodiche: la Giornata la dà subito', async () => {
  const w = await world(TODAY)
  const made = [await w.make({ title: 'A', repeat: DAILY }), await w.make({ title: 'B', repeat: DAILY }), await w.make({ title: 'C', repeat: DAILY })]
  let seen: Record<string, string | undefined> = {}
  const sub = liveQuery(() => w.repo.dayEntries(TODAY)).subscribe(list => (seen = Object.fromEntries(list.map(e => [e.task.title, e.periodic?.repeat?.unit]))))
  for (const p of made) {
    await w.repo.updateTask(p.id, { repeat: WEEKLY })
    await vi.waitFor(() => expect(seen[p.title]).toBe('week'), 1000)
  }
  sub.unsubscribe()
})

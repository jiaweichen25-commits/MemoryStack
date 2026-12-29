/**
 * Le periodiche sotto sequenze casuali di azioni e giorni (spec task periodici §10). Dopo ogni passo valgono sempre le stesse regole
 * (`faults`): mai due volte in corso, mai una scaduta che non è in oggi, mai due scadenze diverse, mai voci sulla riga della periodica.
 * «Ultima volta» è sempre un giorno in cui è ancora spuntata. In più, spuntare e togliere la spunta rimette la scadenza di prima, e «Annulla» toccato subito rimette le righe identiche.
 */
import { addDays, type DateKey } from '../../src/core/dates'
import type { Undo } from '../../src/core/model'
import type { RepeatChoice } from '../../src/core/repeat'
import { DAILY, faults, MONTHLY, photo, WEEKLY, world } from './periodicHelpers'

const REPEATS: RepeatChoice[] = [DAILY, WEEKLY, MONTHLY, { every: 2, unit: 'day', from: 'done' }]

test.each([7, 11, 99, 1234, 555])('seme %i', async start => {
  const w = await world()
  let seed = start
  const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
  const pick = <T,>(list: T[]): T | undefined => list[rnd(Math.max(1, list.length))]
  let today: DateKey = '2027-01-05'
  let undo: Undo | null = null
  const steps: string[] = []
  const binned = new Set<string>()
  for (const [i, repeat] of REPEATS.entries()) await w.make({ title: `P${i}`, repeat, due: addDays(today, i) })
  await w.repo.addTask({ title: 'Normale', categoryId: null, due: null, important: false }, { day: today })

  for (let i = 0; i < 120; i++) {
    const entry = pick(await w.repo.dayEntries(addDays(today, -rnd(3))))
    const later = pick((await w.repo.laterTasks()).filter(t => t.repeat))
    const kind = rnd(12)
    let step = ''
    // L'ora cammina, come nella realtà: dice quale di due spunte dello stesso giorno è l'ultima.
    w.clock(today, `${10 + Math.floor(i / 60)}:${String(i % 60).padStart(2, '0')}`)
    if (entry?.periodic && !entry.done) {
      const due = async () => (await w.repo.getTask(entry.periodic!.id))?.due
      const [before, rows] = [await due(), await photo(w.db)]
      const untick = await w.repo.setDone(entry.id, true)
      // Se era già spuntata in un giorno prima, togliendo questa vale quella e la riga sparisce (spec §7.5): qui solo «Annulla».
      const already = rows.entries.some(e => e.taskId === entry.taskId && e.done && e.deletedAt === null)
      if (rnd(2) || already) {
        await untick()
        expect(await photo(w.db), steps.slice(-8).join(' | ')).toEqual(rows)
      } else {
        await w.repo.setDone(entry.id, false)
        expect(await due(), steps.slice(-8).join(' | ')).toBe(before)
      }
    }
    if (kind < 2) {
      today = addDays(today, 1 + rnd(3))
      await w.go(today)
      step = `giorno ${today}`
    } else if (kind < 6 && entry) {
      undo = await w.repo.setDone(entry.id, !entry.done)
      step = `${entry.done ? 'togli' : 'fai'} ${entry.task.title} il ${entry.date}`
    } else if (kind === 6 && later) {
      undo = await w.repo.bringToday(later.id)
      step = `in oggi ${later.title}`
    } else if (kind === 7 && later) {
      const { periodic, turn } = await w.repo.periodicFor(later.id)
      if (turn && periodic!.due! <= today) undo = (await w.repo.skipPeriodic(later.id))!.undo
      else if (turn) undo = await w.repo.moveToLater(turn.id, today)
      step = `salta o rimanda ${later.title}`
    } else if (kind === 8 && later) {
      undo = (await w.repo.updateTask(later.id, { due: addDays(today, rnd(5)), repeat: pick(REPEATS) }))?.undo ?? null
      step = `modifica ${later.title}`
    } else if (kind === 9 && later) {
      undo = await w.repo.deleteTask(later.id, null)
      binned.add(later.id)
      step = `elimina ${later.title}`
    } else if (kind === 10) {
      const item = pick(await w.repo.trash())
      if (item) await w.repo.restore(item)
      undo = null
      step = `ripristina ${item?.label}`
    } else if (entry && rnd(2)) {
      const { past } = await w.repo.periodicFor(entry.taskId)
      undo = past ? null : ((await w.repo.updateTask(entry.taskId, { repeat: entry.periodic ? null : (pick(REPEATS) as RepeatChoice) }))?.undo ?? null)
      step = `accendi o spegni ${entry.task.title}`
    } else if (undo) {
      await undo()
      undo = null
      step = 'annulla'
    }
    steps.push(step)
    expect(await faults(w.db, today), steps.slice(-8).join(' | ')).toEqual([])
    const tasks = await w.db.tasks.toArray()
    const done = (await w.db.entries.toArray()).filter(e => e.done && e.deletedAt === null)
    // Tranne dopo un'eliminazione: con la periodica nel Cestino le sue volte sono task come le altre, e le spunte non la toccano.
    for (const t of tasks.filter(t => t.repeat && t.lastDone && !binned.has(t.id))) {
      expect(done.some(e => e.date === t.lastDone && tasks.some(v => v.id === e.taskId && v.periodicId === t.id)), `${t.title} ${t.lastDone}: ${steps.slice(-8).join(' | ')}`).toBe(true)
    }
  }
}, 30_000)

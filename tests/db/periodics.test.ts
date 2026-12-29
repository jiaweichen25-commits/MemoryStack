/**
 * Le task periodiche nel database (src/db/periodics.ts; spec task periodici §7.3-7.5): quando entrano in Giornata, il riporto,
 * la spunta che porta alla data dopo, e cosa succede togliendola. Le modifiche e le altre azioni sono in periodics-edit.test.ts.
 */
import { currentDue, type RepeatChoice } from '../../src/core/repeat'
import { putEntry, putTask } from './helpers'
import { DAILY, day, entryOf, faults, photo, WEEKLY, world } from './periodicHelpers'

const p = async (w: Awaited<ReturnType<typeof world>>, id: string) => (await w.repo.getTask(id))!

describe('entrare in Giornata', () => {
  test('entra il giorno della scadenza, dopo le riportate, e resta in Più avanti', async () => {
    const w = await world('2027-01-04')
    const task = await w.make({ due: '2027-01-05' })
    await w.repo.addTask({ title: 'Esercizi', categoryId: null, due: null, important: false }, { day: '2027-01-04' })
    expect(await day(w.repo, '2027-01-04')).toEqual(['☐ Esercizi'])
    await w.go('2027-01-05')
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Esercizi', '☐ Palestra'])
    expect((await w.repo.laterTasks()).map(t => t.id)).toEqual([task.id])
    expect(await w.repo.periodicsInDay()).toEqual(new Set([task.id]))
    const entry = await entryOf(w.repo, '2027-01-05')
    expect(entry.periodic?.id).toBe(task.id)
    expect(entry.task).toMatchObject({ due: '2027-01-05', repeat: null, periodicId: task.id })
  })

  test('creata con la scadenza oggi c\'è subito; con la scadenza domani no', async () => {
    const w = await world()
    await w.make()
    await w.make({ title: 'Domani', due: '2027-01-06' })
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
  })

  test('due aperture insieme, o una dopo l\'altra: una volta sola', async () => {
    const w = await world('2027-01-04')
    await w.make({ due: '2027-01-05' })
    w.clock('2027-01-05')
    await Promise.all([w.repo.runRollover(), w.repo.runRollover()])
    await w.repo.runRollover()
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
  })

  test('app chiusa tre mesi con una quotidiana: una volta sola, e scade oggi (Review Focus 2)', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    await w.go('2027-04-10')
    expect(await day(w.repo, '2027-04-10')).toEqual(['☐ Palestra'])
    expect(currentDue(await p(w, task.id), '2027-04-10')).toBe('2027-04-10')
    expect(await faults(w.db, '2027-04-10')).toEqual([])
  })

  test('settimanale non fatta: arrivata la scadenza dopo resta quella sola; fatta il 14, torna il 19', async () => {
    const w = await world()
    const task = await w.make({ repeat: WEEKLY })
    await w.go('2027-01-12')
    await w.go('2027-01-14')
    const entry = await entryOf(w.repo, '2027-01-14')
    expect(await day(w.repo, '2027-01-14')).toEqual(['☐ Palestra'])
    expect(entry.since).toBe('2027-01-05')
    expect(currentDue(entry.periodic!, '2027-01-14')).toBe('2027-01-12')
    expect((await w.repo.setDone(entry.id, true)).next).toBe('2027-01-19')
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-19', lastDone: '2027-01-14' })
  })

  test('orologio indietro di un giorno: niente si sposta né si duplica', async () => {
    const w = await world()
    await w.make({ repeat: DAILY })
    const before = await photo(w.db)
    await w.go('2027-01-04')
    expect(await photo(w.db)).toEqual(before)
    await w.go('2027-01-05')
    expect(await photo(w.db)).toEqual(before)
  })
})

describe('completarla', () => {
  test('la spunta porta alla data dopo; Annulla rimette le righe identiche', async () => {
    const w = await world()
    const task = await w.make()
    const before = await photo(w.db)
    const undo = await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    expect(undo.next).toBe('2027-02-05')
    expect(await day(w.repo, '2027-01-05')).toEqual(['☑ Palestra'])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-02-05', lastDone: '2027-01-05', location: 'later' })
    expect((await w.repo.periodicsInDay()).size).toBe(0)
    await undo()
    expect(await photo(w.db)).toEqual(before)
  })

  test('una task normale non ha una data dopo', async () => {
    const w = await world()
    await w.repo.addTask({ title: 'Esercizi', categoryId: null, due: '2027-01-05', important: false }, { day: '2027-01-05' })
    expect((await w.repo.setDone((await entryOf(w.repo, '2027-01-05', 'Esercizi')).id, true)).next).toBeNull()
  })

  test('quotidiana di ieri spuntata nella tab di ieri: ieri fatta, quella di oggi da fare; Annulla torna a una sola', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    await w.go('2027-01-06')
    const before = await photo(w.db)
    const undo = await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    expect(undo.next).toBe('2027-01-06')
    expect(await day(w.repo, '2027-01-05')).toEqual(['☑ Palestra'])
    expect(await day(w.repo, '2027-01-06')).toEqual(['☐ Palestra'])
    expect((await entryOf(w.repo, '2027-01-06')).since).toBe('2027-01-06')
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-06', lastDone: '2027-01-05' })
    await undo()
    expect(await photo(w.db)).toEqual(before)
  })

  test('contando dal completamento torna dal giorno in cui è fatta, e non cambia finché non la fai', async () => {
    const w = await world()
    const task = await w.make({ repeat: { every: 3, unit: 'day', from: 'done' } })
    await w.go('2027-01-20')
    const entry = await entryOf(w.repo, '2027-01-20')
    expect(currentDue(entry.periodic!, '2027-01-20')).toBe('2027-01-05')
    expect((await w.repo.setDone(entry.id, true)).next).toBe('2027-01-23')
    expect((await p(w, task.id)).due).toBe('2027-01-23')
  })

  test('due spunte insieme sulla stessa voce: la data avanza una volta sola (Review Focus 3)', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    const { id } = await entryOf(w.repo, '2027-01-05')
    await Promise.all([w.repo.setDone(id, true), w.repo.setDone(id, true)])
    expect((await p(w, task.id)).due).toBe('2027-01-06')
  })

  test('Annulla toccato dopo la mezzanotte: una volta sola, in oggi (Review Focus 1)', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    const undo = await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.go('2027-01-06', '00:00')
    await undo()
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    expect(await day(w.repo, '2027-01-06')).toEqual(['☐ Palestra'])
    expect((await p(w, task.id)).due).toBe('2027-01-05')
    expect(await faults(w.db, '2027-01-06')).toEqual([])
  })
})

describe('togliere la spunta', () => {
  test('in oggi: torna da fare, con la sua scadenza e l\'ultima volta di prima', async () => {
    const w = await world()
    const task = await w.make()
    await w.db.tasks.update(task.id, { lastDone: '2026-12-07' })
    // la volta in corso tiene l'ultima volta di prima
    await w.db.tasks.where('periodicId').equals(task.id).modify({ lastDone: '2026-12-07' })
    const { id } = await entryOf(w.repo, '2027-01-05')
    await w.repo.setDone(id, true)
    await w.repo.setDone(id, false)
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-05', lastDone: '2026-12-07' })
  })

  test('in un giorno passato, e la serie non è andata avanti: torna da fare in oggi al posto di quella dopo', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    const { id } = await entryOf(w.repo, '2027-01-05')
    await w.repo.setDone(id, true)
    await w.go('2027-01-06')
    expect(await day(w.repo, '2027-01-06')).toEqual(['☐ Palestra'])
    await w.repo.setDone(id, false)
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    expect(await day(w.repo, '2027-01-06')).toEqual(['☐ Palestra'])
    expect((await entryOf(w.repo, '2027-01-06')).since).toBe('2027-01-05')
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-05', lastDone: null })
    expect(await faults(w.db, '2027-01-06')).toEqual([])
  })

  test('in un giorno passato, e la serie è già avanti: cambia solo quel giorno', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    const { id } = await entryOf(w.repo, '2027-01-05')
    await w.repo.setDone(id, true)
    await w.go('2027-01-06')
    await w.repo.setDone((await entryOf(w.repo, '2027-01-06')).id, true)
    await w.repo.setDone(id, false)
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    expect(await day(w.repo, '2027-01-06')).toEqual(['☑ Palestra'])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-07', lastDone: '2027-01-06' })
    // e il giorno dopo non si riporta
    await w.go('2027-01-07')
    expect(await day(w.repo, '2027-01-07')).toEqual(['☐ Palestra'])
    expect((await entryOf(w.repo, '2027-01-07')).since).toBe('2027-01-07')
  })

  test.each([0, 1])('due volte fatte nello stesso giorno: tolta la %i, da fare torna la più nuova', async which => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    const first = await entryOf(w.repo, '2027-01-05')
    await w.repo.setDone(first.id, true)
    await w.repo.bringToday(task.id)
    const second = (await w.repo.dayEntries('2027-01-05')).find(e => !e.done)!
    await w.repo.setDone(second.id, true)
    expect((await p(w, task.id)).due).toBe('2027-01-07')
    await w.repo.setDone([first, second][which].id, false)
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra', '☑ Palestra'])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-06', lastDone: '2027-01-05' })
    expect(await faults(w.db, '2027-01-05')).toEqual([])
  })

  test('fatta in anticipo giorni prima: togliere la spunta di oggi non riprende quella scadenza', async () => {
    const w = await world()
    const task = await w.make({ due: '2027-01-15', repeat: { every: 3, unit: 'day', from: 'done' } })
    await w.repo.bringToday(task.id)
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.go('2027-01-08')
    const entry = await entryOf(w.repo, '2027-01-08')
    await w.repo.setDone(entry.id, true)
    await w.repo.setDone(entry.id, false)
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-08', lastDone: '2027-01-05' })
    expect((await entryOf(w.repo, '2027-01-05')).task.due).toBe('2027-01-15')
  })

  test('data riportata indietro a mano dopo averla fatta in anticipo: togliere la spunta non la cambia', async () => {
    const w = await world('2027-01-04')
    const task = await w.make({ due: '2027-01-20' })
    await w.repo.bringToday(task.id)
    await w.repo.setDone((await entryOf(w.repo, '2027-01-04')).id, true)
    await w.repo.updateTask(task.id, { due: '2027-01-05' })
    await w.go('2027-01-05')
    const entry = await entryOf(w.repo, '2027-01-05')
    await w.repo.setDone(entry.id, true)
    await w.repo.setDone(entry.id, false)
    expect((await p(w, task.id)).due).toBe('2027-01-05')
  })

  test('due volte fatte nello stesso giorno contando dal completamento: torna da fare l\'ultima fatta', async () => {
    const w = await world()
    const task = await w.make({ due: '2027-01-15', repeat: { every: 3, unit: 'day', from: 'done' } })
    await w.repo.bringToday(task.id)
    const first = await entryOf(w.repo, '2027-01-05')
    await w.repo.setDone(first.id, true)
    await w.repo.bringToday(task.id)
    w.clock('2027-01-05', '11:00')
    await w.repo.setDone((await w.repo.dayEntries('2027-01-05')).find(e => !e.done)!.id, true)
    await w.repo.setDone(first.id, false)
    expect((await p(w, task.id)).due).toBe('2027-01-08')
    expect(await faults(w.db, '2027-01-05')).toEqual([])
  })

  test('la stessa volta fatta anche il giorno dopo resta fatta', async () => {
    const w = await world()
    const task = await w.make()
    await w.go('2027-01-06')
    await w.repo.setDone((await entryOf(w.repo, '2027-01-06')).id, true)
    const yesterday = await entryOf(w.repo, '2027-01-05')
    await w.repo.setDone(yesterday.id, true)
    expect((await p(w, task.id)).lastDone).toBe('2027-01-06')
    await w.repo.setDone(yesterday.id, false)
    expect(await day(w.repo, '2027-01-06')).toEqual(['☑ Palestra'])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-02-05', lastDone: '2027-01-06' })
  })
})

describe('«ultima volta» dopo aver tolto più spunte', () => {
  /** Quotidiana, fatta il 5 e il 6: siamo al 6. */
  const twoDone = async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.go('2027-01-06')
    await w.repo.setDone((await entryOf(w.repo, '2027-01-06')).id, true)
    return { w, task }
  }

  test('tolta quella di ieri e poi quella di oggi: non è mai stata fatta', async () => {
    const { w, task } = await twoDone()
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, false)
    expect((await p(w, task.id)).lastDone).toBe('2027-01-06')
    await w.repo.setDone((await entryOf(w.repo, '2027-01-06')).id, false)
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-06', lastDone: null })
  })

  test('tolta la spunta di un giorno passato prima di fare quella in corso: vale lo stesso', async () => {
    const w = await world('2027-01-04')
    const task = await w.make({ repeat: WEEKLY })
    await w.repo.setDone((await entryOf(w.repo, '2027-01-04')).id, true)
    await w.go('2027-01-05')
    await w.repo.bringToday(task.id)
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.go('2027-01-07')
    await w.repo.bringToday(task.id)
    await w.repo.updateTask(task.id, { due: '2027-01-20' })
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, false)
    const entry = await entryOf(w.repo, '2027-01-07')
    await w.repo.setDone(entry.id, true)
    await w.repo.setDone(entry.id, false)
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-20', lastDone: '2027-01-04' })
  })

  test('due fatte lo stesso giorno: tolte tutte e due, in qualunque ordine, non resta quel giorno', async () => {
    for (const order of [[0, 1], [1, 0]]) {
      const w = await world()
      const task = await w.make({ repeat: DAILY })
      await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
      await w.repo.bringToday(task.id)
      w.clock('2027-01-05', '11:00')
      await w.repo.setDone((await w.repo.dayEntries('2027-01-05')).find(e => !e.done)!.id, true)
      const ids = (await w.repo.dayEntries('2027-01-05')).map(e => e.id)
      await w.repo.setDone(ids[order[0]], false)
      expect((await p(w, task.id)).lastDone).toBe('2027-01-05')
      await w.repo.setDone(ids[order[1]], false)
      expect((await p(w, task.id)).lastDone).toBeNull()
      expect(await faults(w.db, '2027-01-05')).toEqual([])
    }
  })
})

describe('fatta ieri, ma spuntata oggi per sbaglio', () => {
  /** Scade il 5 e non si fa; il 6 la si spunta in oggi, poi nella tab di ieri. */
  const mistaken = async (repeat: RepeatChoice) => {
    const w = await world()
    const task = await w.make({ repeat })
    await w.go('2027-01-06')
    const today = await entryOf(w.repo, '2027-01-06')
    await w.repo.setDone(today.id, true)
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    return { w, task, today }
  }
  const state = async (w: Awaited<ReturnType<typeof world>>) => [await day(w.repo, '2027-01-05'), await day(w.repo, '2027-01-06')]

  test('tolta la spunta di oggi vale quella di ieri; «Annulla» rimette le righe identiche', async () => {
    const { w, task, today } = await mistaken(WEEKLY)
    const before = await photo(w.db)
    const undo = await w.repo.setDone(today.id, false)
    expect(await state(w)).toEqual([['☑ Palestra'], []])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-12', lastDone: '2027-01-05' })
    expect(await faults(w.db, '2027-01-06')).toEqual([])
    await undo()
    expect(await photo(w.db)).toEqual(before)
  })

  test('doppio tocco: il secondo non fa niente, anche se la riga non c\'è più', async () => {
    const { w, today } = await mistaken(WEEKLY)
    await w.repo.setDone(today.id, false)
    const before = await photo(w.db)
    await (await w.repo.setDone(today.id, false))()
    expect(await photo(w.db)).toEqual(before)
  })

  test('contando dal completamento, si conta da ieri; anche se la prossima era già stata portata in oggi', async () => {
    for (const early of [false, true]) {
      const { w, task, today } = await mistaken({ every: 3, unit: 'day', from: 'done' })
      if (early) await w.repo.bringToday(task.id)
      await w.repo.setDone(today.id, false)
      expect(await state(w)).toEqual([['☑ Palestra'], early ? ['☐ Palestra'] : []])
      expect(await p(w, task.id)).toMatchObject({ due: '2027-01-08', lastDone: '2027-01-05' })
      expect(await faults(w.db, '2027-01-06')).toEqual([])
    }
  })

  test('una quotidiana chiede quella di oggi, una volta sola', async () => {
    const { w, task, today } = await mistaken(DAILY)
    await w.repo.setDone(today.id, false)
    expect(await state(w)).toEqual([['☑ Palestra'], ['☐ Palestra']])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-06', lastDone: '2027-01-05' })
    expect(await faults(w.db, '2027-01-06')).toEqual([])
  })

  test('se oggi è stata fatta anche quella dopo, si continua a contare da oggi', async () => {
    const { w, task, today } = await mistaken({ every: 3, unit: 'day', from: 'done' })
    await w.repo.bringToday(task.id)
    w.clock('2027-01-06', '11:00')
    await w.repo.setDone((await w.repo.dayEntries('2027-01-06')).find(e => !e.done)!.id, true)
    await w.repo.setDone(today.id, false)
    expect(await state(w)).toEqual([['☑ Palestra'], ['☑ Palestra']])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-09', lastDone: '2027-01-06' })
  })

  test('se intanto la data è stata cambiata a mano, quella resta', async () => {
    const { w, task, today } = await mistaken(WEEKLY)
    await w.repo.updateTask(task.id, { due: '2027-01-20' })
    await w.repo.setDone(today.id, false)
    expect(await state(w)).toEqual([['☑ Palestra'], []])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-20', lastDone: '2027-01-05' })
  })
})

test('con lo storico lungo resta aperta una riga sola: le volte fatte non si rileggono a ogni tocco', async () => {
  const w = await world()
  await w.make({ repeat: DAILY })
  for (let d = 5; d <= 12; d++) {
    const date = `2027-01-${String(d).padStart(2, '0')}`
    await w.go(date)
    await w.repo.setDone((await entryOf(w.repo, date)).id, true)
  }
  const turns = async () => (await w.db.tasks.toArray()).filter(t => t.periodicId !== null)
  expect((await turns()).map(t => t.location)).toEqual(Array(8).fill('past'))
  // tolta la spunta, quella torna in Giornata, e la riga sa di essere periodica
  await w.repo.setDone((await entryOf(w.repo, '2027-01-12')).id, false)
  expect((await turns()).filter(t => t.location === 'day')).toHaveLength(1)
  expect((await entryOf(w.repo, '2027-01-12')).periodic?.title).toBe('Palestra')
  expect((await entryOf(w.repo, '2027-01-11')).periodic).toBeNull()
  // una task già fatta su cui si accende «Periodica» è subito storico
  const task = await w.repo.addTask({ title: 'Bolletta', categoryId: null, due: null, important: false }, { day: '2027-01-12' })
  await w.repo.setDone((await entryOf(w.repo, '2027-01-12', 'Bolletta')).id, true)
  await w.repo.updateTask(task.id, { due: '2027-01-12', repeat: DAILY })
  expect((await w.db.tasks.get(task.id))?.location).toBe('past')
})

test('se la periodica non c\'è più, una volta senza spunta torna da fare come una task normale', async () => {
  const w = await world()
  const gone = await putTask(w.db, 'Palestra', { periodicId: 'sparita', location: 'past', due: '2027-01-04' })
  const entry = await putEntry(w.db, gone, '2027-01-04', { done: true, doneAt: 1 })
  await w.repo.setDone(entry.id, false)
  expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
  expect((await entryOf(w.repo, '2027-01-05')).periodic).toBeNull()
  expect((await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)).next).toBeNull()
})

test('categoria eliminata: la perdono sia la periodica sia la volta in corso (Review Focus 4)', async () => {
  const w = await world()
  const [studio] = await w.repo.categories('task')
  const task = await w.make({ categoryId: studio.id })
  expect((await entryOf(w.repo, '2027-01-05')).category?.id).toBe(studio.id)
  await w.repo.deleteCategory(studio.id)
  expect((await p(w, task.id)).categoryId).toBeNull()
  expect((await entryOf(w.repo, '2027-01-05')).category).toBeNull()
})

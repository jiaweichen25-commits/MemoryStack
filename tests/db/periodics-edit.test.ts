/**
 * Cosa si può fare a una task periodica (src/db/periodics.ts e repo.ts; spec task periodici §7.3, §7.6-7.9): portarla in oggi, saltarla,
 * rimandarla, eliminarla e ripristinarla, modificarla, accendere e spegnere «Periodica». Ogni «Annulla» rimette le righe identiche.
 */
import { putEntry, putTask } from './helpers'
import { DAILY, day, entryOf, faults, MONTHLY, photo, WEEKLY, world } from './periodicHelpers'

type World = Awaited<ReturnType<typeof world>>
const p = async (w: World, id: string) => (await w.repo.getTask(id))!
/** L'azione, poi il suo «Annulla»: le righe devono tornare identiche. */
async function undoes(w: World, act: () => Promise<{ undo: () => Promise<void> } | (() => Promise<void>)>) {
  const before = await photo(w.db)
  const got = await act()
  const after = await photo(w.db)
  expect(after).not.toEqual(before)
  await (typeof got === 'function' ? got : got.undo)()
  expect(await photo(w.db)).toEqual(before)
  await act()
}

describe('portarla, saltarla, rimandarla', () => {
  test('«In oggi» in anticipo: in Più avanti resta la stessa scadenza; il secondo tocco non fa niente', async () => {
    const w = await world()
    const task = await w.make({ due: '2027-01-08', repeat: WEEKLY })
    await undoes(w, async () => (await w.repo.bringToday(task.id))!)
    expect(await w.repo.bringToday(task.id)).toBeNull()
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    expect((await p(w, task.id)).due).toBe('2027-01-08')
    // non fatta, si riporta anche prima della scadenza; fatta in anticipo, la serie va avanti di uno
    await w.go('2027-01-06')
    expect(await day(w.repo, '2027-01-06')).toEqual(['☐ Palestra'])
    expect((await w.repo.setDone((await entryOf(w.repo, '2027-01-06')).id, true)).next).toBe('2027-01-15')
  })

  test('salta: passa alla data dopo e «ultima volta» non cambia; il secondo tocco non salta altro (Review Focus 3)', async () => {
    const w = await world()
    const task = await w.make()
    await undoes(w, async () => (await w.repo.skipPeriodic(task.id))!)
    expect(await day(w.repo, '2027-01-05')).toEqual([])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-02-05', lastDone: null })
    expect(await w.repo.skipPeriodic(task.id)).toBeNull()
    expect((await p(w, task.id)).due).toBe('2027-02-05')
  })

  test('saltata dopo giorni: nei giorni passati resta non fatta, e non torna', async () => {
    const w = await world()
    const task = await w.make()
    await w.go('2027-01-06')
    expect((await w.repo.skipPeriodic(task.id))?.next).toBe('2027-02-05')
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    await w.go('2027-01-07')
    expect(await day(w.repo, '2027-01-07')).toEqual([])
    // spuntarla poi in ieri l'altro cambia solo quel giorno, e l'ultima volta
    expect((await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)).next).toBeNull()
    expect(await p(w, task.id)).toMatchObject({ due: '2027-02-05', lastDone: '2027-01-05' })
  })

  test('rimandata: esce, la scadenza resta, e quel giorno torna', async () => {
    const w = await world()
    const task = await w.make({ due: '2027-01-08', repeat: WEEKLY })
    await w.repo.bringToday(task.id)
    const turn = (await w.repo.periodicFor(task.id)).turn!
    await undoes(w, () => w.repo.moveToLater(turn.id, '2027-01-05'))
    expect(await day(w.repo, '2027-01-05')).toEqual([])
    expect((await p(w, task.id)).due).toBe('2027-01-08')
    await w.go('2027-01-08')
    expect(await day(w.repo, '2027-01-08')).toEqual(['☐ Palestra'])
  })

  test('rimandata oggi e spuntata nella tab di ieri: conta come fatta', async () => {
    const w = await world()
    const task = await w.make({ due: '2027-01-08', repeat: WEEKLY })
    await w.repo.bringToday(task.id)
    await w.go('2027-01-06')
    await w.repo.moveToLater((await w.repo.periodicFor(task.id)).turn!.id, '2027-01-06')
    expect((await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)).next).toBe('2027-01-15')
    expect(await faults(w.db, '2027-01-06')).toEqual([])
  })
})

describe('eliminarla', () => {
  test('una riga nel Cestino, lo storico resta; ripristinata torna in Giornata se è scaduta', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.go('2027-01-06')
    await undoes(w, () => w.repo.deleteTask(task.id, null))
    expect((await w.repo.trash()).map(i => i.label)).toEqual(['Palestra'])
    expect(await day(w.repo, '2027-01-06')).toEqual([])
    expect(await day(w.repo, '2027-01-05')).toEqual(['☑ Palestra'])
    await w.go('2027-01-07')
    expect(await day(w.repo, '2027-01-07')).toEqual([])
    await w.repo.restore((await w.repo.trash())[0])
    expect(await day(w.repo, '2027-01-07')).toEqual(['☐ Palestra'])
    expect(await faults(w.db, '2027-01-07')).toEqual([])
  })

  test('eliminata dalla volta in corso è la periodica che va nel Cestino', async () => {
    const w = await world()
    const task = await w.make()
    await w.repo.deleteTask((await w.repo.periodicFor(task.id)).turn!.id, '2027-01-05')
    expect((await w.repo.trash()).map(i => i.id)).toEqual([task.id])
    expect(await w.repo.laterTasks()).toEqual([])
  })

  test('eliminata per sempre: le volte fatte restano', async () => {
    const w = await world()
    const task = await w.make()
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.repo.deleteTask(task.id, null)
    await w.repo.deleteForever((await w.repo.trash())[0])
    expect(await day(w.repo, '2027-01-05')).toEqual(['☑ Palestra'])
    expect((await w.repo.periodicFor((await entryOf(w.repo, '2027-01-05')).taskId)).past).toBe(false)
  })

  test('tolta una spunta mentre è nel Cestino, e poi ripristinata: resta quella sola', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.repo.deleteTask(task.id, null)
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, false)
    await w.repo.restore((await w.repo.trash())[0])
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    expect((await p(w, task.id)).due).toBe('2027-01-05')
    expect(await faults(w.db, '2027-01-05')).toEqual([])
  })

  test('una volta già fatta si elimina da sola: la periodica non cambia', async () => {
    const w = await world()
    const task = await w.make()
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.repo.deleteTask((await entryOf(w.repo, '2027-01-05')).taskId, '2027-01-05')
    expect(await day(w.repo, '2027-01-05')).toEqual([])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-02-05', deletedAt: null })
  })
})

describe('modificarla', () => {
  test('titolo e categoria: cambiano periodica e volta in corso, da qualunque delle due; le fatte no', async () => {
    const w = await world()
    const [studio] = await w.repo.categories('task')
    const task = await w.make({ repeat: DAILY })
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.go('2027-01-06')
    await w.go('2027-01-07')
    const { turn } = await w.repo.periodicFor(task.id)
    await w.repo.updateTask(turn!.id, { title: 'Corsa', categoryId: studio.id, important: true, repeat: DAILY })
    expect(await p(w, task.id)).toMatchObject({ title: 'Corsa', categoryId: studio.id, important: true, due: '2027-01-06' })
    expect(await day(w.repo, '2027-01-07')).toEqual(['☐ Corsa'])
    expect(await day(w.repo, '2027-01-06')).toEqual(['☐ Corsa'])
    expect(await day(w.repo, '2027-01-05')).toEqual(['☑ Palestra'])
    // una volta già fatta cambia da sola, e solo titolo e categoria
    const past = await entryOf(w.repo, '2027-01-05')
    expect((await w.repo.periodicFor(past.taskId)).past).toBe(true)
    await w.repo.updateTask(past.taskId, { title: 'Piscina', categoryId: null, due: '2027-03-01', important: true, repeat: null })
    expect((await entryOf(w.repo, '2027-01-05', 'Piscina')).task).toMatchObject({ due: '2027-01-05', important: false })
    expect((await p(w, task.id)).title).toBe('Corsa')
  })

  test('data futura: la volta scaduta esce dalla Giornata, e lo si può annullare; quella portata in anticipo resta', async () => {
    const w = await world()
    const task = await w.make()
    await undoes(w, async () => (await w.repo.updateTask(task.id, { due: '2027-01-20', repeat: MONTHLY }))!)
    expect(await day(w.repo, '2027-01-05')).toEqual([])
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-20', repeat: { ...MONTHLY, day: 20 } })
    await w.repo.bringToday(task.id)
    expect(await w.repo.updateTask(task.id, { due: '2027-01-22' })).toBeNull()
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    expect(await faults(w.db, '2027-01-05')).toEqual([])
  })

  test('data di oggi su una futura: entra subito', async () => {
    const w = await world()
    const task = await w.make({ due: '2027-01-20' })
    await w.repo.updateTask(task.id, { due: '2027-01-05' })
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
  })

  test('solo il titolo di una mensile del 31 che ora scade il 28 febbraio: poi torna il 31 marzo', async () => {
    const w = await world('2027-01-31')
    const task = await w.make()
    await w.repo.setDone((await entryOf(w.repo, '2027-01-31')).id, true)
    await w.repo.updateTask(task.id, { title: 'Affitto', repeat: MONTHLY })
    await w.go('2027-02-28')
    expect((await w.repo.setDone((await entryOf(w.repo, '2027-02-28', 'Affitto')).id, true)).next).toBe('2027-03-31')
  })

  test('solo il titolo, salvato dopo la mezzanotte: la serie non si sposta (Review Focus 5)', async () => {
    const w = await world()
    const task = await w.make({ repeat: WEEKLY })
    w.clock('2027-01-12', '00:01')
    await w.repo.updateTask(task.id, { title: 'Corsa', repeat: WEEKLY })
    expect(await p(w, task.id)).toMatchObject({ title: 'Corsa', due: '2027-01-05', repeat: { ...WEEKLY, day: 5 } })
  })

  test('ripetizione cambiata: la prossima scadenza resta quella che si leggeva', async () => {
    const w = await world()
    const task = await w.make({ repeat: WEEKLY })
    await w.go('2027-01-14') // si legge «Scaduta lun 12»
    await w.repo.updateTask(task.id, { repeat: MONTHLY })
    expect(await p(w, task.id)).toMatchObject({ due: '2027-01-12', repeat: { ...MONTHLY, day: 12 } })
    expect(await faults(w.db, '2027-01-14')).toEqual([])
    expect((await w.repo.setDone((await entryOf(w.repo, '2027-01-14')).id, true)).next).toBe('2027-02-12')
  })
})

describe('accendere «Periodica»', () => {
  const plain = { title: 'Palestra', categoryId: null, important: false }

  test('su una task di Più avanti: la riga stessa diventa la periodica', async () => {
    const w = await world()
    const task = await w.repo.addTask({ ...plain, due: null }, 'later')
    await w.repo.updateTask(task.id, { due: '2027-01-08', repeat: WEEKLY })
    expect(await p(w, task.id)).toMatchObject({ location: 'later', due: '2027-01-08', repeat: { ...WEEKLY, day: 8 } })
    expect(await day(w.repo, '2027-01-05')).toEqual([])
    await w.repo.updateTask(task.id, { due: '2027-01-05' })
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
  })

  test('in Giornata con la scadenza oggi: resta al suo posto, e compare in Più avanti', async () => {
    const w = await world()
    const task = await w.repo.addTask({ ...plain, due: null }, { day: '2027-01-05' })
    await w.repo.addTask({ ...plain, title: 'Dopo', due: null }, { day: '2027-01-05' })
    expect(await w.repo.updateTask(task.id, { due: '2027-01-05', repeat: DAILY })).toBeNull()
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra', '☐ Dopo'])
    const { periodic, turn } = await w.repo.periodicFor(task.id)
    expect(turn?.id).toBe(task.id)
    expect((await w.repo.laterTasks()).map(t => t.id)).toEqual([periodic?.id])
  })

  test('in Giornata con la scadenza futura: esce, con «Annulla»', async () => {
    const w = await world()
    const task = await w.repo.addTask({ ...plain, due: null }, { day: '2027-01-05' })
    await undoes(w, async () => (await w.repo.updateTask(task.id, { due: '2027-01-08', repeat: WEEKLY }))!)
    expect(await day(w.repo, '2027-01-05')).toEqual([])
    expect((await w.repo.laterTasks()).map(t => t.due)).toEqual(['2027-01-08'])
  })

  test('«Annulla» toccato dopo mezzanotte: la task torna anche in oggi, una volta sola', async () => {
    for (const opened of [true, false]) {
      const w = await world()
      const task = await w.repo.addTask({ ...plain, due: null }, { day: '2027-01-05' })
      w.clock('2027-01-05', '23:59')
      const { undo } = (await w.repo.updateTask(task.id, { due: '2027-01-08', repeat: WEEKLY }))!
      // il giorno nuovo può essere già cominciato nell'app, o cominciare subito dopo
      if (opened) await w.go('2027-01-06', '00:00')
      else w.clock('2027-01-06', '00:00')
      await undo()
      await w.go('2027-01-06', '00:01')
      expect([await day(w.repo, '2027-01-05'), await day(w.repo, '2027-01-06')]).toEqual([['☐ Palestra'], ['☐ Palestra']])
      expect((await entryOf(w.repo, '2027-01-06')).since).toBe('2027-01-05')
      expect(await w.repo.laterTasks()).toEqual([])
    }
  })

  test('su una già fatta: quella è la prima volta', async () => {
    const w = await world()
    const task = await w.repo.addTask({ ...plain, due: null }, { day: '2027-01-05' })
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.repo.updateTask(task.id, { due: '2027-01-05', repeat: WEEKLY })
    expect(await day(w.repo, '2027-01-05')).toEqual(['☑ Palestra'])
    expect((await w.repo.laterTasks())[0]).toMatchObject({ due: '2027-01-12', lastDone: '2027-01-05' })
  })

  test('su una fatta giorni prima, poi rimandata e riportata in oggi: senza spunta resta da fare', async () => {
    const w = await world()
    const task = await w.repo.addTask({ ...plain, due: null }, { day: '2027-01-05' })
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.repo.moveToLater(task.id, '2027-01-05')
    await w.go('2027-01-08')
    await w.repo.bringToday(task.id)
    await w.repo.updateTask(task.id, { due: '2027-01-08', repeat: WEEKLY })
    const today = await entryOf(w.repo, '2027-01-08')
    await w.repo.setDone(today.id, true)
    await w.repo.setDone(today.id, false)
    expect(await day(w.repo, '2027-01-08')).toEqual(['☐ Palestra'])
    expect((await w.repo.laterTasks())[0].due).toBe('2027-01-08')
    expect(await faults(w.db, '2027-01-08')).toEqual([])
  })

  test('su una di Più avanti che è già stata in Giornata: i giorni passati restano', async () => {
    const w = await world()
    const task = await putTask(w.db, 'Palestra', { location: 'later' })
    await putEntry(w.db, task, '2027-01-04')
    await w.repo.updateTask(task.id, { due: '2027-01-08', repeat: WEEKLY })
    expect(await day(w.repo, '2027-01-04')).toEqual(['☐ Palestra'])
    expect(await w.repo.laterTasks()).toHaveLength(1)
    expect(await faults(w.db, '2027-01-05')).toEqual([])
  })
})

describe('spegnere «Periodica»', () => {
  test('con la volta in Giornata: una task sola, con i suoi giorni; le fatte restano', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.go('2027-01-06')
    await w.go('2027-01-07')
    await w.repo.updateTask(task.id, { title: 'Corsa', repeat: null })
    expect(await w.repo.laterTasks()).toEqual([])
    expect(await day(w.repo, '2027-01-07')).toEqual(['☐ Corsa'])
    expect(await day(w.repo, '2027-01-06')).toEqual(['☐ Corsa'])
    expect(await day(w.repo, '2027-01-05')).toEqual(['☑ Palestra'])
    const entry = await entryOf(w.repo, '2027-01-07', 'Corsa')
    expect(entry.task).toMatchObject({ id: task.id, due: '2027-01-07', repeat: null, periodicId: null, lastDone: null, location: 'day' })
    expect(entry.periodic).toBeNull()
    expect((await w.repo.setDone(entry.id, true)).next).toBeNull()
    await w.go('2027-01-08')
    expect(await day(w.repo, '2027-01-08')).toEqual([])
  })

  test('senza volta in Giornata resta in Più avanti', async () => {
    const w = await world()
    const task = await w.make({ due: '2027-01-08' })
    await w.repo.updateTask(task.id, { repeat: null, due: null })
    expect(await p(w, task.id)).toMatchObject({ location: 'later', due: null, repeat: null })
  })

  test('importante, scade oggi e l\'orario è passato: l\'avviso risulta già dato', async () => {
    const w = await world()
    const nine = +new Date(2027, 0, 5, 9)
    const task = await w.make({ important: true })
    await w.repo.updateTask(task.id, { repeat: null })
    expect(await p(w, task.id)).toMatchObject({ remindedDue: '2027-01-05', remindedAt: nine })
    // con l'orario ancora da venire no
    await w.repo.setSetting('reminderTime', '18:00')
    const other = await w.make({ important: true, title: 'Altra' })
    await w.repo.updateTask(other.id, { repeat: null })
    expect(await p(w, other.id)).toMatchObject({ remindedDue: null, remindedAt: null })
  })

  test('riaccesa dopo: una sola in corso', async () => {
    const w = await world()
    const task = await w.make({ repeat: DAILY })
    await w.repo.updateTask(task.id, { repeat: null })
    await w.repo.updateTask(task.id, { repeat: DAILY })
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    expect(await w.repo.laterTasks()).toHaveLength(1)
    expect(await faults(w.db, '2027-01-05')).toEqual([])
  })
})

test('annullare una periodica appena creata la toglie, con la sua volta', async () => {
  const w = await world()
  const before = await photo(w.db)
  await (await w.repo.addPeriodic({ title: 'Palestra', categoryId: null, due: '2027-01-05', important: false, repeat: DAILY })).undo()
  expect(await photo(w.db)).toEqual(before)
})

test('pulizia: dopo 30 giorni spariscono le volte rimaste senza nessuna voce, non le altre', async () => {
  const w = await world()
  const task = await w.make({ due: '2027-01-08', repeat: WEEKLY })
  await w.repo.bringToday(task.id)
  const turn = (await w.repo.periodicFor(task.id)).turn!
  await w.repo.moveToLater(turn.id, '2027-01-05')
  await w.repo.purgeTrash()
  expect(await w.db.tasks.get(turn.id)).toBeDefined()
  w.clock('2027-02-10')
  await w.repo.purgeTrash()
  expect(await w.db.tasks.get(turn.id)).toBeUndefined()
  expect(await w.db.tasks.get(task.id)).toBeDefined()
})

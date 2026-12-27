/**
 * Il ripristino nel database (repo.mergeBackup): tutto o niente, impostazioni comprese solo ad app vuota, Cestino e riporto che non fanno danni.
 */
import type { BackupData } from '../../src/core/export/backup'
import { bootstrap } from '../../src/ui/bootstrap'
import { docRow, freshRepo, putDocumentRow, putEntry, putNoteRow, putTask } from './helpers'
import { DAILY, day, entryOf, faults, MONTHLY, WEEKLY, world } from './periodicHelpers'

const old = +new Date(2026, 9, 1)

/** Un backup preso da un altro telefono, preparato da `fill`. */
async function backupOf(fill: (x: Awaited<ReturnType<typeof freshRepo>>) => Promise<unknown>): Promise<BackupData> {
  const other = await freshRepo()
  await fill(other)
  return other.repo.exportData()
}

test('app vuota: tutto torna, con le impostazioni del backup e quelle del telefono al loro posto', async () => {
  const data = await backupOf(async ({ db, repo }) => {
    await putTask(db, 'Tesina')
    await repo.setSetting('archiveAutoClean', '3m')
    await repo.setSetting('lastRolloverDate', '2026-12-01')
  })
  const { repo } = await freshRepo()
  expect(await repo.isEmpty()).toBe(true)
  await repo.setSetting('folderJournal', { folderId: 'f' })
  await repo.setSetting('reminderTime', '07:00')
  await repo.mergeBackup(data, 'app')
  expect(await repo.isEmpty()).toBe(false)
  const now = await repo.exportData()
  expect({ ...now, exportedAt: 0, settings: [] }).toEqual({ ...data, exportedAt: 0, settings: [] })
  expect(await repo.getSetting('archiveAutoClean', 'off')).toBe('3m')
  expect(await repo.getSetting('lastRolloverDate', null)).toBe('2026-12-01')
  expect(await repo.getSetting('reminderTime', '')).toBe('07:00')
  expect(await repo.getSetting('folderJournal', null)).toEqual({ folderId: 'f' })
})

test('app con dati: le impostazioni restano le sue', async () => {
  const data = await backupOf(async ({ repo }) => repo.setSetting('archiveAutoClean', '3m'))
  const { db, repo } = await freshRepo()
  await putNoteRow(db)
  await repo.mergeBackup(data, 'backup')
  expect(await repo.getSetting('archiveAutoClean', 'off')).toBe('off')
})

test('ciò che torna nel Cestino non lo svuota la pulizia di oggi', async () => {
  const data = await backupOf(async ({ db }) => putDocumentRow(db, { id: 'd', deletedAt: old }))
  const { repo } = await freshRepo()
  await repo.mergeBackup(data, 'app')
  expect(await repo.purgeTrash()).toEqual({ count: 0, fileNames: [] })
  expect((await repo.allDocuments()).map(d => d.id)).toEqual(['d'])
})

test('una task non finita di dieci giorni fa torna nel suo giorno, e il riporto non la porta a oggi', async () => {
  const data = await backupOf(async ({ db }) => putEntry(db, await putTask(db, 'Vecchia'), '2026-11-29'))
  const { db, repo } = await freshRepo()
  await putEntry(db, await putTask(db, 'Di ieri'), '2026-12-08')
  await repo.runRollover()
  await repo.mergeBackup(data, 'app')
  await repo.runRollover()
  expect((await repo.dayEntries('2026-11-29')).map(e => e.task.title)).toEqual(['Vecchia'])
  expect((await repo.dayEntries('2026-12-09')).map(e => e.task.title)).toEqual(['Di ieri'])
})

test('ripristinando dal Cestino una task tornata, non si risveglia la copia nascosta', async () => {
  const data = await backupOf(async ({ db }) => {
    const task = await putTask(db, 'Tesina', { deletedAt: old })
    await putEntry(db, task, '2026-12-08', { deletedAt: old, done: true })
    await putEntry(db, task, '2026-12-07', { deletedAt: old - 5 })
  })
  const { repo } = await freshRepo()
  await repo.mergeBackup(data, 'app')
  await repo.restore((await repo.trash())[0])
  expect(await repo.dayEntries('2026-12-08')).toHaveLength(1)
  expect(await repo.dayEntries('2026-12-07')).toHaveLength(0)
})

test('se una scrittura fallisce non cambia niente', async () => {
  const data = await backupOf(async ({ db }) => putNoteRow(db))
  const { db, repo } = await freshRepo()
  await putNoteRow(db, { text: 'mia' })
  const before = await repo.exportData()
  vi.spyOn(db.documents, 'bulkPut').mockRejectedValueOnce(new Error('disco pieno'))
  await expect(repo.mergeBackup({ ...data, documents: [docRow()] }, 'app')).rejects.toThrow()
  expect(await repo.exportData()).toEqual(before)
})

describe('le periodiche', () => {
  test('importare un JSON con una periodica scaduta: dopo l\'avvio è in Giornata', async () => {
    const other = await world('2026-12-05')
    await other.make({ due: '2027-01-04' })
    const w = await world()
    await w.repo.importData(await other.repo.exportData())
    await bootstrap(w.repo)
    expect(await day(w.repo, '2027-01-05')).toEqual(['☐ Palestra'])
    expect(await faults(w.db, '2027-01-05')).toEqual([])
  })

  test('un backup vecchio non fa rifare ciò che è già fatto (Review Focus 4: la categoria omonima vale anche per le volte)', async () => {
    const w = await world()
    const [studio] = await w.repo.categories('task')
    await w.make({ categoryId: studio.id })
    const data = await w.repo.exportData()
    await w.repo.setDone((await entryOf(w.repo, '2027-01-05')).id, true)
    await w.repo.mergeBackup({ ...data, categories: data.categories.map(c => ({ ...c, id: `altra-${c.id}` })), tasks: data.tasks.map(t => ({ ...t, categoryId: t.categoryId && `altra-${t.categoryId}` })) }, 'backup')
    await bootstrap(w.repo)
    expect(await day(w.repo, '2027-01-05')).toEqual(['☑ Palestra'])
    expect((await w.repo.laterTasks())[0]).toMatchObject({ due: '2027-02-05', categoryId: studio.id })
    expect((await entryOf(w.repo, '2027-01-05')).category?.id).toBe(studio.id)
  })

  test.each([3, 17, 41, 77, 1009, 2027])('due copie che vanno ognuna per conto suo: unite, le regole valgono sempre (seme %i)', async start => {
    let seed = start
    const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n
    const pick = <T,>(list: T[]): T | undefined => list[rnd(Math.max(1, list.length))]
    const REPEATS = [DAILY, WEEKLY, MONTHLY]
    /** Qualche azione a caso, in giorni diversi. */
    const live = async (w: Awaited<ReturnType<typeof world>>, from: number): Promise<void> => {
      for (let i = 0; i < 12; i++) {
        const today = `2027-01-${String(from + Math.floor(i / 4)).padStart(2, '0')}`
        await w.go(today)
        const entry = pick(await w.repo.dayEntries(today))
        const later = pick((await w.repo.laterTasks()).filter(t => t.repeat))
        const kind = rnd(7)
        if (kind < 3 && entry) await w.repo.setDone(entry.id, !entry.done)
        else if (kind === 3 && later) await w.repo.skipPeriodic(later.id)
        else if (kind === 4 && later) await w.repo.updateTask(later.id, { repeat: rnd(2) ? null : pick(REPEATS)! })
        else if (kind === 5 && entry) await w.repo.updateTask(entry.taskId, { title: `T${rnd(9)}`, repeat: pick(REPEATS)! })
        else if (kind === 6 && later) await w.repo.deleteTask(later.id, null)
      }
    }
    const a = await world()
    for (const [i, repeat] of REPEATS.entries()) await a.make({ title: `P${i}`, repeat })
    await a.repo.addTask({ title: 'Normale', categoryId: null, due: null, important: false }, { day: '2027-01-05' })
    const b = await world()
    await b.repo.importData(await a.repo.exportData())
    await live(a, 6)
    await live(b, 6 + rnd(3))
    for (const take of ['app', 'backup'] as const) {
      const w = await world('2027-01-11')
      await w.repo.importData(await a.repo.exportData())
      await bootstrap(w.repo)
      await w.repo.mergeBackup(await b.repo.exportData(), take)
      await bootstrap(w.repo)
      expect(await faults(w.db, '2027-01-11'), take).toEqual([])
      // nessuna task della Giornata resta senza un giorno in cui si vede
      const entries = (await w.db.entries.toArray()).filter(e => e.deletedAt === null)
      const lost = (await w.db.tasks.toArray()).filter(t => t.deletedAt === null && t.location === 'day' && !entries.some(e => e.taskId === t.id))
      expect(lost.map(t => t.title), take).toEqual([])
    }
  })
})

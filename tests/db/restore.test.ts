/**
 * Il ripristino nel database (repo.mergeBackup): tutto o niente, impostazioni comprese solo ad app vuota, Cestino e riporto che non fanno danni.
 */
import type { BackupData } from '../../src/core/export/backup'
import { docRow, freshRepo, putDocumentRow, putEntry, putNoteRow, putTask } from './helpers'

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

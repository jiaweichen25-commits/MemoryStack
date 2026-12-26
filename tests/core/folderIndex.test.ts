/**
 * L'indice della cartella di backup (core/folderIndex.ts): i riservati stanno solo nella parte cifrata, dividere e riunire ridà gli stessi dati,
 * e un file rovinato, a metà o di un'app più nuova si riconosce.
 */
import { type BackupData, SCHEMA_VERSION } from '../../src/core/export/backup'
import { joinIndex, readIndex, readmeText, readSealed, splitIndex } from '../../src/core/folderIndex'
import type { FolderFile, Lock } from '../../src/core/folderPlan'
import type { Note } from '../../src/core/model'
import { docRow, imageRow } from '../db/helpers'

const lock: Lock = { keyId: 'k', kdf: 'PBKDF2-HMAC-SHA256', rounds: 600_000, salt: 's', iv: 'i', key: 'c' }
const at = (path: string, over: Partial<FolderFile> = {}): FolderFile => ({ path, size: 1, modified: 2, sha256: 'impronta', ...over })
const note = (over: Partial<Note>): Note => ({ id: crypto.randomUUID(), createdAt: 0, updatedAt: 0, deletedAt: null, title: '', text: 'Nota', categoryId: null, reserved: false, ...over })

const data: BackupData = {
  app: 'SessionTracker', schemaVersion: SCHEMA_VERSION, exportedAt: 7, categories: [], tasks: [], entries: [], settings: [{ key: 'archiveAutoClean', value: '3m' }],
  notes: [note({ id: 'n1', text: 'Spesa' }), note({ id: 'n-segreta', title: 'TitoloSegreto', text: 'TestoSegreto', reserved: true }), note({ id: 'n-cestino', title: 'CestinoSegreto', reserved: true, deletedAt: 5 })],
  documents: [
    docRow({ id: 'd1', name: 'Reti', fileName: 'd1.pdf' }),
    imageRow({ id: 'd-segreto', name: 'NomeSegreto', fileName: 'd-segreto.png', thumb: 'data:AnteprimaSegreta', reserved: true }),
    docRow({ id: 'd-cestino', name: 'PdfSegreto', fileName: 'd-cestino.pdf', reserved: true, deletedAt: 5 }),
  ],
}
const files = {
  d1: at('Leggere/Reti.pdf', { was: 'Leggere/Vecchio.pdf' } as object),
  'd-segreto': at('Riservati/aa.cifrato', { keyId: 'k' }),
  // Un riservato che nella cartella ha ancora solo la copia in chiaro: il suo nome non deve finire nell'indice leggibile.
  'd-cestino': at('Leggere/PdfSegreto.pdf'),
}
const cleanup = [at('Immagini/NomeSegreto.png')]
const ids = { folderId: 'cartella', writerId: 'telefono', lock, sealedData: 'Riservati/dati.cifrato' }

test('nell\'indice leggibile non c\'è niente di riservato', () => {
  const { index } = splitIndex(data, files, cleanup, ids)
  const text = JSON.stringify(index)
  expect(text).not.toMatch(/segret|d-cestino|n-cestino|PdfSegreto/i)
  expect(text).toContain('Spesa')
  expect(index.files.d1).toEqual(files.d1)
  expect(index).toMatchObject({ app: 'SessionTracker-cartella', format: 1, folderId: 'cartella', writerId: 'telefono', exportedAt: 7, lock, sealedData: 'Riservati/dati.cifrato', cleanup: [] })
})

test('dividere, scrivere, leggere e riunire ridà tutto', () => {
  const { index, sealed } = splitIndex(data, files, cleanup, ids)
  const read = readIndex(JSON.stringify(index))
  if (read.kind !== 'ok') throw new Error(read.kind)
  const back = joinIndex(read.index, readSealed(JSON.stringify(sealed)))
  const byId = <T extends { id: string }>(rows: T[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id))
  expect(byId(back.data.notes)).toEqual(byId(data.notes))
  expect(byId(back.data.documents)).toEqual(byId(data.documents))
  expect(back.data.settings).toEqual(data.settings)
  expect(back.files).toEqual(files)
  expect(readSealed(JSON.stringify(sealed)).cleanup).toEqual(cleanup)
})

test('senza la parte cifrata c\'è solo il resto', () => {
  const { index } = splitIndex(data, files, cleanup, ids)
  const back = joinIndex(index, null)
  expect(back.data.notes.map(n => n.id)).toEqual(['n1'])
  expect(Object.keys(back.files)).toEqual(['d1'])
})

test('senza niente di riservato non serve la parte cifrata, e ciò che è da togliere sta nell\'indice', () => {
  const plain = { ...data, notes: [data.notes[0]], documents: [data.documents[0]] }
  const { index, sealed } = splitIndex(plain, { d1: files.d1 }, cleanup, { ...ids, lock: null, sealedData: null })
  expect(sealed).toBeNull()
  expect(index.cleanup).toEqual(cleanup)
  expect(index).not.toHaveProperty('lock')
  expect(index).not.toHaveProperty('sealedData')
  // Con una password già creata, ma niente da cifrare, il lock resta e i dati riservati no.
  const later = splitIndex(plain, { d1: files.d1 }, [], ids)
  expect(later.sealed).toBeNull()
  expect(later.index.lock).toEqual(lock)
  expect(later.index).not.toHaveProperty('sealedData')
})

test('qualcosa di riservato senza una password è un errore, mai un indice in chiaro', () => {
  expect(() => splitIndex(data, files, [], { ...ids, lock: null })).toThrow()
})

describe('leggere', () => {
  const good = JSON.stringify(splitIndex(data, files, cleanup, ids).index)
  const change = (over: object) => JSON.stringify({ ...JSON.parse(good), ...over })

  test('niente file, niente indice', () => {
    expect(readIndex(null)).toEqual({ kind: 'none' })
  })

  test.each([
    ['vuoto', ''],
    ['null', 'null'],
    ['di un\'altra app', '{"app":"altro"}'],
    ['senza dati', '{"app":"SessionTracker-cartella","format":1}'],
    ['tagliato a metà', good.slice(0, good.length / 2)],
    ['senza una tabella', change({ data: { ...data, notes: undefined } })],
    ['con un percorso che esce', change({ files: { d1: at('../fuori.pdf') } })],
    ['con un percorso di troppo', change({ files: { d1: at('Leggere/a/b.pdf') } })],
    ['con «..» come nome', change({ files: { d1: at('Leggere/..') } })],
    ['con una cartella sconosciuta', change({ files: { d1: at('Altro/a.pdf') } })],
    ['con il percorso di prima che esce', change({ files: { d1: { ...at('Leggere/a.pdf'), was: '/etc/a' } } })],
    ['con un file da togliere che esce', change({ cleanup: [at('a.pdf')] })],
    ['con i dati riservati fuori posto', change({ sealedData: 'Leggere/x.pdf' })],
  ])('%s → broken', (_, text) => {
    expect(readIndex(text)).toEqual({ kind: 'broken' })
  })

  test('di un\'app più nuova', () => {
    expect(readIndex(change({ format: 2 }))).toEqual({ kind: 'newer' })
    expect(readIndex(change({ data: { ...data, schemaVersion: SCHEMA_VERSION + 1 } }))).toEqual({ kind: 'newer' })
  })

  test('dati di uno schema vecchio si aggiornano quando si riuniscono', () => {
    const { reserved: _, ...old } = docRow({ id: 'd1' })
    const read = readIndex(change({ data: { ...data, schemaVersion: 7, notes: [], documents: [old] } }))
    if (read.kind !== 'ok') throw new Error(read.kind)
    const back = joinIndex(read.index, null)
    expect(back.data.schemaVersion).toBe(SCHEMA_VERSION)
    expect(back.data.documents[0].reserved).toBe(false)
  })

  test('una parte cifrata rovinata si rifiuta', () => {
    expect(() => readSealed('{')).toThrow('Il file è danneggiato.')
    expect(() => readSealed('{"data":{"notes":[]}}')).toThrow('Il file è danneggiato.')
    expect(() => readSealed(JSON.stringify({ data: { notes: [], documents: [] }, files: { a: at('../x') }, cleanup: [] }))).toThrow('Il file è danneggiato.')
  })
})

test('LEGGIMI dice cos\'è, cosa non toccare e come si apre il resto', () => {
  expect(readmeText()).toMatch(/SessionTracker/)
  expect(readmeText()).toMatch(/Riservati/)
  expect(readmeText()).toMatch(/password/)
})

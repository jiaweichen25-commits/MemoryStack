/**
 * Ripristinare da una cartella di backup (spec Backup §7.8), dalla schermata: il riepilogo, la password, le cose diverse, i file che tornano o no,
 * l'interruzione, e quando la cartella diventa quella dell'app. Cartella e file dell'app sono finti (fakeFolder.ts).
 */
import { enableAutoUnmount, type VueWrapper } from '@vue/test-utils'
import { INDEX, readIndex } from '../../src/core/folderIndex'
import type { FolderJournal } from '../../src/core/folderPlan'
import type { SessionDb } from '../../src/db/schema'
import { FolderError } from '../../src/platform/backupFolder'
import { deleteDocuments } from '../../src/platform/documentFiles'
import { useBusy } from '../../src/ui/busy'
import { useLayers } from '../../src/ui/layers'
import { useMediaImport } from '../../src/ui/mediaImport'
import { useSnackbar } from '../../src/ui/snackbar'
import { putDocumentRow, putNoteRow, putTask } from '../db/helpers'
import { type Disk, disk, fakeFolder } from './fakeFolder'
import { button, dialog, mountApp, openFromMenu, pressBack, screen, settle, stack } from './helpers'

const env = vi.hoisted(() => ({ folder: null as unknown as Record<string | symbol, unknown>, files: (): string[] => [] }))
vi.mock('../../src/platform/backupFolder', async original => ({
  ...(await original<object>()),
  backupFolder: new Proxy({}, { get: (_, key) => env.folder[key] }),
}))
vi.mock('../../src/platform/documentFiles', async original => ({
  ...(await original<object>()),
  listDocumentFiles: vi.fn(async () => env.files()),
  deleteDocuments: vi.fn(async () => {}),
}))
const lock = vi.hoisted(() => ({ lockAvailable: vi.fn(async () => true), unlock: vi.fn(async () => true), setSecureScreen: vi.fn(async (_: boolean) => {}) }))
vi.mock('../../src/platform/deviceLock', () => lock)

let fake: ReturnType<typeof fakeFolder>
enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fake = fakeFolder()
  fake.mineDisk = null
  env.folder = fake.folder as never
  env.files = () => [...fake.app.keys()]
})
afterEach(async () => {
  useLayers().closeAll()
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  useSnackbar().hide()
  vi.clearAllMocks()
})

const backup = (w: VueWrapper) => screen(w, 'Backup')
const has = (w: VueWrapper, text: string) => vi.waitFor(() => expect(backup(w).text()).toContain(text))
const snack = (w: VueWrapper, text: string) => vi.waitFor(() => expect(w.get('.snackbar.show').text()).toContain(text))
const tap = async (w: VueWrapper, text: string) => {
  await vi.waitFor(() => expect(button(backup(w), text)).toBeTruthy())
  useSnackbar().hide()
  await button(backup(w), text).trigger('click')
}
const row = (w: VueWrapper, text: string) => backup(w).findAll('.set-row').find(r => r.get('.set-text').text().startsWith(text))!
/** Il pannello aperto: quello di un test prima può essere ancora montato, chiuso. */
const panel = async (w: VueWrapper, layer: 'restoreSheet' | 'passwordSheet' = 'restoreSheet') => {
  await vi.waitFor(() => {
    expect(stack().at(-1)).toBe(layer)
    expect(w.findAll('.sheet.open')).toHaveLength(1)
  })
  return w.get('.sheet.open')
}
const journalOf = (repo: { getSetting<T>(k: 'folderJournal', d: T): Promise<T> }) => repo.getSetting<FolderJournal>('folderJournal', null as never)
const indexOf = (d: Disk) => {
  const read = readIndex(fake.read(INDEX, d))
  if (read.kind !== 'ok') throw new Error(read.kind)
  return read.index
}
async function addPdf(db: SessionDb, name: string, over: object = {}) {
  fake.app.set(`${name}.pdf`, `contenuto di ${name}`)
  return putDocumentRow(db, { id: name, name, fileName: `${name}.pdf`, size: 1_000_000, ...over })
}
async function open(fill: (db: SessionDb) => Promise<unknown> = async () => {}) {
  const app = await mountApp(fill)
  await openFromMenu(app.wrapper, 'Backup')
  return app
}

/** Un altro telefono ha fatto il backup in `where`: due PDF, uno riservato (con la password «cavallo blu»), una nota e una task. */
async function theirs(name = 'Vecchio telefono', { reserved = true, more = async (_: SessionDb) => {} } = {}): Promise<Disk> {
  const where = disk(name)
  const { wrapper } = await open(async db => {
    await addPdf(db, 'Reti')
    await addPdf(db, 'Paga', { reserved })
    await putNoteRow(db, { id: 'n', title: 'Spesa', text: 'latte' })
    await putTask(db, 'Studiare', { id: 't', location: 'later' })
    await more(db)
  })
  fake.nextPick = where
  await tap(wrapper, 'Scegli la cartella')
  await tap(wrapper, 'Aggiorna backup')
  if (reserved) {
    const p = await panel(wrapper, 'passwordSheet')
    for (const field of p.findAll('input')) await field.setValue('cavallo blu')
    await button(p, 'Salva').trigger('click')
  }
  await snack(wrapper, 'Backup aggiornato.')
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  wrapper.unmount()
  useLayers().closeAll()
  useSnackbar().hide()
  // L'app si toglie: file, chiave e cartella non ci sono più.
  fake.app.clear()
  fake.loseKey()
  fake.mineDisk = null
  fake.log.length = 0
  return where
}
const from = async (w: VueWrapper, where: Disk) => {
  fake.nextPick = where
  await tap(w, 'Ripristina da un backup')
  return panel(w)
}

test('telefono nuovo: password sbagliata, poi giusta; torna tutto, la cartella è la sua e il backup dopo non copia niente', async () => {
  const where = await theirs()
  const { wrapper, db, repo } = await open()
  const p = await from(wrapper, where)
  expect(p.get('h2').text()).toBe('Backup del 9 dicembre 2026')
  expect(p.text()).toContain("Torna tutto com'era: 1 file (1 MB), 1 nota e 1 task.")
  await vi.waitFor(() => expect(lock.setSecureScreen).toHaveBeenLastCalledWith(true))
  expect(button(p, 'Ripristina').attributes('disabled')).toBeDefined()
  await p.get('input').setValue('sbagliata')
  await button(p, 'Ripristina').trigger('click')
  await vi.waitFor(() => expect(p.text()).toContain('Password sbagliata. Non è cambiato niente.'))
  expect(await db.documents.count()).toBe(0)
  await p.get('input').setValue('cavallo blu')
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinati 2 file.')
  expect((await db.documents.toArray()).map(d => [d.id, d.reserved]).sort()).toEqual([['Paga', true], ['Reti', false]])
  expect(await db.notes.count()).toBe(1)
  expect(await db.tasks.count()).toBe(1)
  expect(Object.fromEntries(fake.app)).toEqual({ 'Reti.pdf': 'contenuto di Reti', 'Paga.pdf': 'contenuto di Paga' })
  await has(wrapper, 'SessionTracker, in Vecchio telefono')
  await has(wrapper, 'Ultimo backup: oggi')
  await has(wrapper, 'Tutti i file sono nella cartella.')
  expect(fake.keptKey).toBe(indexOf(where).lock!.keyId)
  expect(indexOf(where).writerId).toBe((await journalOf(repo)).writerId)
  fake.log.length = 0
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato.')
  expect(fake.log.filter(l => l.startsWith('copy '))).toEqual([])
})

test('il vecchio telefono, dopo, trova la cartella di un\'altra installazione', async () => {
  const where = await theirs('Chiavetta', { reserved: false })
  const old = indexOf(where).writerId
  const { wrapper } = await open()
  await button(await from(wrapper, where), 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinati 2 file.')
  expect(indexOf(where).writerId).not.toBe(old)
})

test('senza i riservati: il resto torna, e la cartella non diventa quella dell\'app', async () => {
  const where = await theirs()
  const before = new Map(where.items)
  const { wrapper, db, repo } = await open()
  await button(await from(wrapper, where), 'Ripristina senza i riservati').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file, senza i riservati.')
  expect((await db.documents.toArray()).map(d => d.id)).toEqual(['Reti'])
  expect(backup(wrapper).find('.empty').exists()).toBe(true)
  expect(await journalOf(repo)).toBeNull()
  expect(where.items).toEqual(before)
})

test('app con dati: cosa manca, i nomi dei diversi, e «Tieni quelli dell\'app» già scelto', async () => {
  const where = await theirs('Vecchio', { reserved: false })
  const mine = async (db: SessionDb) => {
    await addPdf(db, 'Reti', { name: 'Reti 2' })
    await putNoteRow(db, { id: 'n', title: 'Spesa', text: 'pane' })
  }
  const { wrapper, db } = await open(mine)
  const p = await from(wrapper, where)
  expect(p.text()).toContain("All'app mancano 1 file (1 MB) e 1 task. Quello che c'è già resta.")
  expect(p.text()).toContain('2 elementi sono diversi da quelli del backup')
  expect(p.text()).toContain('«Spesa» e «Reti 2»')
  const radios = p.findAll<HTMLInputElement>('input[type=radio]')
  expect(radios.map(r => r.element.checked)).toEqual([true, false])
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file.')
  expect((await db.notes.get('n'))?.text).toBe('pane')
  expect((await db.documents.get('Reti'))?.name).toBe('Reti 2')
  expect(await db.documents.count()).toBe(2)
})

test('«Metti quelli del backup»: le cose diverse diventano come nel backup', async () => {
  const where = await theirs('Vecchio', { reserved: false })
  const { wrapper, db } = await open(async db => {
    await addPdf(db, 'Reti')
    await addPdf(db, 'Paga')
    await putNoteRow(db, { id: 'n', title: 'Spesa', text: 'pane' })
    await putTask(db, 'Studiare', { id: 't', location: 'later' })
  })
  const p = await from(wrapper, where)
  expect(p.text()).toContain("All'app non manca niente.")
  expect(p.text()).toContain('1 elemento è diverso da quello del backup')
  await p.findAll('input[type=radio]')[1].setValue(true)
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristino finito.')
  expect((await db.notes.get('n'))?.text).toBe('latte')
})

test('con la password compaiono altre cose diverse: prima di toccare qualcosa si fanno vedere', async () => {
  const where = await theirs()
  const { wrapper, db } = await open(db => addPdf(db, 'Paga', { name: 'Paga di maggio', reserved: true }))
  const p = await from(wrapper, where)
  expect(p.text()).not.toContain('Paga di maggio')
  await p.get('input[type=password]').setValue('cavallo blu')
  await button(p, 'Ripristina').trigger('click')
  await vi.waitFor(() => expect(p.text()).toContain('«Paga di maggio»'))
  expect(await db.notes.count()).toBe(0)
  expect(p.find('input[type=password]').exists()).toBe(false)
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file.')
  expect((await db.documents.get('Paga'))?.name).toBe('Paga di maggio')
})

test('la scheda c\'è ma il file manca: torna; un file che c\'è non si tocca', async () => {
  const { wrapper, db } = await open(async db => {
    await addPdf(db, 'Reti')
    await addPdf(db, 'Fisica')
  })
  fake.nextPick = disk()
  await tap(wrapper, 'Scegli la cartella')
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato.')
  await vi.waitFor(() => expect(row(wrapper, 'Ripristina').attributes('disabled')).toBeUndefined())
  fake.app.delete('Reti.pdf')
  fake.app.set('Fisica.pdf', 'intatto')
  fake.log.length = 0
  await row(wrapper, 'Ripristina').trigger('click')
  const p = await panel(wrapper)
  expect(p.text()).toContain("All'app manca 1 file (1 MB). Quello che c'è già resta.")
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file.')
  expect(fake.app.get('Reti.pdf')).toBe('contenuto di Reti')
  expect(fake.app.get('Fisica.pdf')).toBe('intatto')
  expect(fake.log).toEqual(['out Reti.pdf'])
  expect(await db.documents.count()).toBe(2)
  expect(useMediaImport().files.value?.has('Reti.pdf') ?? true).toBe(true)
})

test('file assenti o rovinati nella cartella: gli altri tornano, e quelli si dicono per nome', async () => {
  const where = await theirs('Vecchio', { reserved: false, more: async db => void (await addPdf(db, 'Fisica'), await addPdf(db, 'Zoologia')) })
  fake.drop('Leggere/Fisica.pdf', where)
  fake.write('Leggere/Paga.pdf', 'rovinato', where)
  const { wrapper, db } = await open()
  await button(await from(wrapper, where), 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinati 2 file. 2 non ci sono o sono rovinati: «Fisica» e un altro.')
  expect(await db.documents.count()).toBe(4)
  expect([...fake.app.keys()].sort()).toEqual(['Reti.pdf', 'Zoologia.pdf'])
  // La scritta resta nella schermata.
  await has(wrapper, '2 non ci sono o sono rovinati')
})

test('un file che nella cartella ha ancora il nome di prima si trova', async () => {
  const where = await theirs('Vecchio', { reserved: false })
  const index = indexOf(where)
  index.files.Reti = { ...index.files.Reti, path: 'Leggere/Reti nuove.pdf', was: 'Leggere/Reti.pdf' }
  fake.write(INDEX, JSON.stringify(index), where)
  const { wrapper } = await open()
  await button(await from(wrapper, where), 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinati 2 file.')
  expect(fake.app.get('Reti.pdf')).toBe('contenuto di Reti')
})

test('annullato a metà: le schede ci sono, rifacendolo si completa, e dall\'app non si cancella niente', async () => {
  const where = await theirs('Vecchio', { reserved: false })
  const { wrapper, db } = await open()
  let go = () => {}
  let n = 0
  fake.during = () => (++n === 2 ? new Promise<void>(r => (go = r)) : undefined)
  await button(await from(wrapper, where), 'Ripristina').trigger('click')
  await vi.waitFor(() => expect(useBusy().work.value).toBe('restore'))
  await vi.waitFor(() => expect(n).toBe(2))
  expect(wrapper.findAll('.nav-item').find(i => i.text().includes('Backup'))!.text()).toContain('Ripristino in corso… 50%')
  await tap(wrapper, 'Annulla')
  go()
  await has(wrapper, 'Ripristino interrotto. Rifallo per completarlo.')
  expect(await db.documents.count()).toBe(2)
  expect(fake.app.size).toBe(1)
  expect(fake.mineDisk).toBeNull()
  fake.during = null
  await button(await from(wrapper, where), 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file.')
  expect(fake.app.size).toBe(2)
  expect(deleteDocuments).not.toHaveBeenCalled()
  await has(wrapper, 'SessionTracker, in Vecchio')
})

test('spazio insufficiente sul telefono: niente cambia', async () => {
  const where = await theirs('Vecchio', { reserved: false })
  fake.free.phone = 150e6
  const { wrapper, db } = await open()
  await button(await from(wrapper, where), 'Ripristina').trigger('click')
  await has(wrapper, 'Spazio insufficiente: servono 202 MB, liberi 150 MB.')
  expect(await db.documents.count()).toBe(0)
  expect(fake.log).toEqual([])
})

test('con una cartella sua e una chiave sua, ripristinare da un\'altra non cambia né l\'una né l\'altra', async () => {
  const other = await theirs('Altra')
  const own = await theirs('Mia')
  const ownKey = indexOf(own).lock!.keyId
  const { wrapper, repo } = await open()
  let p = await from(wrapper, own)
  await p.get('input').setValue('cavallo blu')
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinati 2 file.')
  await has(wrapper, 'SessionTracker, in Mia')
  const journal = await journalOf(repo)
  const before = new Map(other.items)

  fake.nextPick = other
  await row(wrapper, 'Cartella').trigger('click')
  await vi.waitFor(() => expect(dialog(wrapper).text()).toContain("Qui c'è già un backup"))
  await button(dialog(wrapper), 'Ripristina').trigger('click')
  p = await panel(wrapper)
  useSnackbar().hide()
  await p.get('input[type=password]').setValue('cavallo blu')
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristino finito.')
  expect(fake.keptKey).toBe(ownKey)
  expect(fake.mineDisk).toBe(own)
  expect(await journalOf(repo)).toEqual(journal)
  expect(other.items).toEqual(before)
})

test('l\'app svuotata: da «Aggiorna backup» si passa al ripristino', async () => {
  const { wrapper, db } = await open(db => addPdf(db, 'Reti'))
  fake.nextPick = disk()
  await tap(wrapper, 'Scegli la cartella')
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato.')
  await db.documents.clear()
  fake.app.clear()
  await tap(wrapper, 'Aggiorna backup')
  await vi.waitFor(() => expect(dialog(wrapper).text()).toContain("L'app è vuota"))
  await button(dialog(wrapper), 'Ripristina').trigger('click')
  await button(await panel(wrapper), 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file.')
  expect(fake.app.get('Reti.pdf')).toBe('contenuto di Reti')
})

test('la cartella in uso, dove ha scritto un altro telefono: ripristinandola torna dell\'app', async () => {
  const { wrapper, repo } = await open(db => addPdf(db, 'Reti'))
  fake.nextPick = disk()
  await tap(wrapper, 'Scegli la cartella')
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato.')
  const index = indexOf(fake.mineDisk!)
  fake.write(INDEX, JSON.stringify({ ...index, writerId: 'altro' }))
  await tap(wrapper, 'Aggiorna backup')
  await vi.waitFor(() => expect(dialog(wrapper).text()).toContain("Qui c'è già un backup"))
  await button(dialog(wrapper), 'Ripristina').trigger('click')
  const p = await panel(wrapper)
  expect(p.text()).toContain("All'app non manca niente.")
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristino finito.')
  expect(indexOf(fake.mineDisk!).writerId).toBe((await journalOf(repo)).writerId)
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato.')
})

test('una cartella senza backup, o con uno che non si legge: lo dice', async () => {
  const { wrapper } = await open()
  fake.nextPick = disk('Vuota')
  await tap(wrapper, 'Ripristina da un backup')
  await snack(wrapper, "Qui non c'è un backup di SessionTracker.")
  fake.nextPick = disk('Rotta')
  fake.write(INDEX, '{rotto', fake.nextPick)
  await tap(wrapper, 'Ripristina da un backup')
  await vi.waitFor(() => expect(dialog(wrapper).text()).toContain('I dati di questo backup sono rovinati.'))
  await button(dialog(wrapper), 'Annulla').trigger('click')
  expect(fake.log).toEqual([])
})

test.each<[string, (w: VueWrapper) => unknown]>([
  ['«Annulla»', async w => button(await panel(w), 'Annulla').trigger('click')],
  ['Indietro', () => pressBack()],
  ['il velo', w => w.get('.restore-scrim').trigger('click')],
])('chiuso il pannello con %s: niente cambia e il lavoro si libera', async (_, close) => {
  const where = await theirs()
  const { wrapper, db } = await open()
  await from(wrapper, where)
  expect(useBusy().work.value).toBe('restore')
  await close(wrapper)
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  await settle(30)
  expect(await db.documents.count()).toBe(0)
  expect(stack()).toEqual(['backup'])
})

test('un errore nei dati: «i dati non sono cambiati», e il lavoro si libera', async () => {
  const where = await theirs('Vecchio', { reserved: false })
  const { wrapper, repo, db } = await open()
  vi.spyOn(repo, 'mergeBackup').mockRejectedValueOnce(new Error('disco'))
  await button(await from(wrapper, where), 'Ripristina').trigger('click')
  await has(wrapper, 'Ripristino non riuscito: i dati non sono cambiati.')
  expect(await db.documents.count()).toBe(0)
  expect(useBusy().work.value).toBeNull()
})

test('una password mai usata su questo telefono: prima di adottare la cartella serve l\'impronta; negata, si ripristina e basta', async () => {
  const where = await theirs()
  lock.unlock.mockClear()
  lock.unlock.mockResolvedValueOnce(false)
  const { wrapper, db, repo } = await open(db => putNoteRow(db, { id: 'mia', title: 'Mia', reserved: true }))
  const p = await from(wrapper, where)
  await p.get('input').setValue('cavallo blu')
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinati 2 file.')
  expect(lock.unlock).toHaveBeenCalledTimes(1)
  expect(await db.documents.count()).toBe(2)
  expect(fake.mineDisk).toBeNull()
  expect(fake.keptKey).toBeNull()
  expect(await journalOf(repo)).toBeNull()
})

test('un lucchetto senza niente di riservato non diventa la password dell\'app', async () => {
  const where = await theirs('Preparata', { reserved: false })
  const read = indexOf(where)
  fake.write(INDEX, JSON.stringify({ ...read, lock: await fake.folder.newKey('di un altro') }), where)
  fake.loseKey()
  const { wrapper, repo } = await open()
  await button(await from(wrapper, where), 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinati 2 file.')
  await vi.waitFor(async () => expect((await journalOf(repo))?.lock).toBeNull())
})

test('un file cifrato di una scheda non più riservata: chiede la password; senza, è perso solo lui', async () => {
  const where = await theirs()
  const read = indexOf(where)
  const keyId = read.lock!.keyId
  // La scheda è in chiaro nell'indice, ma nella cartella c'è solo la copia cifrata.
  const { sealedData: _, ...open1 } = read
  const file = await fake.folder.unlock(read.lock!, 'cavallo blu').then(() => ({ path: 'Riservati/x.cifrato', size: 0, modified: 1, sha256: 'sha:contenuto di Paga', keyId }))
  fake.write(file.path, ['CIFRATO', keyId, 'x.cifrato', btoa('contenuto di Paga')].join('|'), where)
  file.size = fake.read(file.path, where)!.length
  const doc = { ...read.data.documents[0], id: 'Paga', name: 'Paga', fileName: 'Paga.pdf', reserved: false }
  fake.write(INDEX, JSON.stringify({ ...open1, data: { ...read.data, documents: [doc, ...read.data.documents] }, files: { Paga: file, ...read.files } }), where)
  fake.loseKey()

  const { wrapper } = await open()
  const p = await from(wrapper, where)
  expect(p.text()).toContain('Password dei riservati')
  await button(p, 'Ripristina senza i riservati').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file, senza i riservati.')
  await has(wrapper, "1 non c'è o è rovinato: «Paga».")
  expect([...fake.app.keys()]).toEqual(['Reti.pdf'])
  const q = await from(wrapper, where)
  await q.get('input').setValue('cavallo blu')
  await button(q, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file.')
  expect(fake.app.get('Paga.pdf')).toBe('contenuto di Paga')
})

test('app chiusa mentre la cartella diventava la sua: rifacendo il ripristino si rimedia', async () => {
  const where = await theirs('V', { reserved: false })
  fake.mineDisk = where
  const { wrapper, repo } = await open()
  await tap(wrapper, 'Aggiorna backup').catch(() => {})
  await vi.waitFor(() => expect(wrapper.find('.dialog').exists()).toBe(true))
  await button(dialog(wrapper), 'Ripristina').trigger('click')
  await button(await panel(wrapper), 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinati 2 file.')
  await vi.waitFor(async () => expect((await journalOf(repo))?.folderId).toBe(indexOf(where).folderId))
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato.')
})

test('la chiave non si riesce a tenere: la cartella non diventa quella dell\'app a metà', async () => {
  const where = await theirs()
  fake.folder.keepKey = async () => {
    throw new FolderError('FAILED')
  }
  const { wrapper } = await open()
  const p = await from(wrapper, where)
  await p.get('input').setValue('cavallo blu')
  await button(p, 'Ripristina').trigger('click')
  await has(wrapper, 'Qualcosa non ha funzionato. Riprova.')
  expect(fake.mineDisk).toBeNull()
})

test.each(['rovinati', 'spariti'])('i dati riservati %s: con la password giusta lo dice, e il resto si ripristina', async how => {
  const where = await theirs()
  const path = indexOf(where).sealedData!
  if (how === 'spariti') fake.drop(path, where)
  else fake.write(path, 'rotto', where)
  const { wrapper } = await open()
  const p = await from(wrapper, where)
  await p.get('input').setValue('cavallo blu')
  await button(p, 'Ripristina').trigger('click')
  await vi.waitFor(() => expect(p.text()).toContain('I riservati di questo backup sono rovinati: si può ripristinare solo il resto.'))
  expect(p.find('input').exists()).toBe(false)
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file, senza i riservati.')
  expect([...fake.app.keys()]).toEqual(['Reti.pdf'])
})

test('i dati riservati rovinati, con la chiave già sul telefono: il pannello si apre lo stesso', async () => {
  const where = await theirs()
  await fake.folder.unlock(indexOf(where).lock!, 'cavallo blu')
  fake.write(indexOf(where).sealedData!, 'rotto', where)
  const { wrapper } = await open()
  const p = await from(wrapper, where)
  expect(p.text()).toContain('I riservati di questo backup sono rovinati')
  await button(p, 'Ripristina').trigger('click')
  await snack(wrapper, 'Ripristinato 1 file, senza i riservati.')
})

test('la cartella sparisce mentre si prova la password: lo dice', async () => {
  const where = await theirs()
  const { wrapper } = await open()
  const p = await from(wrapper, where)
  where.state = 'missing'
  await p.get('input').setValue('cavallo blu')
  await button(p, 'Ripristina').trigger('click')
  await has(wrapper, 'La cartella non si trova.')
})

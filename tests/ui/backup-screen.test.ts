/**
 * La schermata Backup (spec Backup §7.1-7.7): la scelta della cartella, «Aggiorna backup» con l'avanzamento, le scritte che restano quando
 * qualcosa va storto, il promemoria nel menù e i lavori che si escludono. La cartella è finta (fakeFolder.ts); la password è in backup-password.test.ts.
 */
import { enableAutoUnmount, type VueWrapper } from '@vue/test-utils'
import { INDEX } from '../../src/core/folderIndex'
import type { FolderJournal } from '../../src/core/folderPlan'
import type { SessionDb } from '../../src/db/schema'
import { useBusy } from '../../src/ui/busy'
import { useLayers } from '../../src/ui/layers'
import { useSnackbar } from '../../src/ui/snackbar'
import { putDocumentRow, putNoteRow } from '../db/helpers'
import { disk, fakeFolder } from './fakeFolder'
import { button, dialog, mountApp, openFromMenu, pressBack, screen, settle, sheet, stack } from './helpers'

const env = vi.hoisted(() => ({ folder: null as unknown as Record<string | symbol, unknown> }))
vi.mock('../../src/platform/backupFolder', async original => ({
  ...(await original<object>()),
  backupFolder: new Proxy({}, { get: (_, key) => env.folder[key] }),
}))
const lock = vi.hoisted(() => ({ lockAvailable: vi.fn(async () => true), unlock: vi.fn(async () => true), setSecureScreen: vi.fn(async () => {}) }))
vi.mock('../../src/platform/deviceLock', () => lock)

let fake: ReturnType<typeof fakeFolder>
enableAutoUnmount(afterEach)
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fake = fakeFolder()
  fake.mineDisk = null
  env.folder = fake.folder as never
})
afterEach(async () => {
  useLayers().closeAll()
  // Il lavoro di un test non deve restare in corso nel successivo.
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  useSnackbar().hide()
  vi.clearAllMocks()
})

/** L'app con `names` tra i PDF, sulla schermata Backup. */
async function start(names: string[] = [], more: (db: SessionDb) => Promise<unknown> = async () => {}) {
  const app = await mountApp(async db => {
    for (const name of names) await addPdf(db, name)
    await more(db)
  })
  await openFromMenu(app.wrapper, 'Backup')
  return app
}
async function addPdf(db: SessionDb, name: string, over: object = {}) {
  fake.app.set(`${name}.pdf`, `contenuto di ${name}`)
  return putDocumentRow(db, { id: name, name, fileName: `${name}.pdf`, size: 1_000_000, ...over })
}
const backup = (w: VueWrapper) => screen(w, 'Backup')
const has = (w: VueWrapper, text: string) => vi.waitFor(() => expect(backup(w).text()).toContain(text))
const snack = (w: VueWrapper, text: string) => vi.waitFor(() => expect(w.get('.snackbar.show').text()).toContain(text))
const tap = async (w: VueWrapper, text: string) => {
  await vi.waitFor(() => expect(button(backup(w), text)).toBeTruthy())
  await button(backup(w), text).trigger('click')
}
const row = (w: VueWrapper, text: string) => backup(w).findAll('.set-row').find(r => r.get('.set-text').text().startsWith(text))!
const menu = (w: VueWrapper, label = 'Backup') => w.findAll('.nav-item').find(i => i.get('.nav-label').element.firstChild?.textContent === label)!
const choose = async (w: VueWrapper, where = disk('Documenti')) => {
  fake.nextPick = where
  await tap(w, 'Scegli la cartella')
  return where
}
const update = async (w: VueWrapper) => {
  useSnackbar().hide()
  await tap(w, 'Aggiorna backup')
  await snack(w, 'Backup aggiornato')
}
const lift = () => {
  let go = () => {}
  const wait = new Promise<void>(r => (go = r))
  return { wait, go }
}

test('dal menù si apre Backup; la scritta sta lì e non più sotto Esporta', async () => {
  const { wrapper } = await mountApp()
  await vi.waitFor(() => expect(menu(wrapper).get('small').text()).toBe('Ultimo backup: 3 giorni fa'))
  expect(menu(wrapper, 'Esporta').find('small').exists()).toBe(false)
  expect(menu(wrapper).get('.ms').text()).toBe('folder_copy')
  await openFromMenu(wrapper, 'Backup')
  expect(stack()).toEqual(['backup'])
  expect(backup(wrapper).get('.empty').text()).toContain("Una copia fuori dall'app")
  expect(backup(wrapper).text()).toContain('Scegli una cartella: dentro trovi i tuoi file, che si aprono anche senza SessionTracker.')
})

test('prima volta: si sceglie, si aggiorna, si vede a che punto è; il menù lo ripete', async () => {
  const { wrapper, db, repo } = await start(['Reti', 'Fisica'])
  await choose(wrapper)
  await has(wrapper, 'Nessun backup ancora')
  await has(wrapper, '2 file nuovi, 2 MB')
  expect(menu(wrapper).get('small').text()).toBe('Nessun backup ancora · 2 file nuovi')
  expect(row(wrapper, 'Cartella').text()).toContain('SessionTracker, in Documenti')
  expect(backup(wrapper).text()).toContain('La cartella è su questo telefono: copiala ogni tanto sul computer. Se perdi il telefono, perdi anche lei.')

  const first = lift()
  fake.during = () => first.wait
  await tap(wrapper, 'Aggiorna backup')
  await has(wrapper, '1 di 2')
  expect(backup(wrapper).get('.card').text()).toMatch(/Backup in corso….*Copio «(Reti|Fisica)»…/)
  expect(menu(wrapper).get('small').text()).toBe('Backup in corso… 0%')
  expect(row(wrapper, 'Cartella').attributes('disabled')).toBeDefined()
  expect(fake.awake).toBe(true)
  first.go()
  await snack(wrapper, 'Backup aggiornato.')
  await has(wrapper, 'Ultimo backup: oggi')
  await has(wrapper, 'Tutti i file sono nella cartella.')
  await vi.waitFor(() => expect(fake.awake).toBe(false))
  await vi.waitFor(() => expect(menu(wrapper).get('small').text()).toBe('Ultimo backup: oggi'))

  await addPdf(db, 'Chimica')
  await vi.waitFor(() => expect(menu(wrapper).get('small').text()).toBe('Ultimo backup: oggi · 1 file nuovo'))
  // Oltre 14 giorni la scritta è evidenziata.
  await repo.setSetting('lastFolderBackupAt', +new Date(2026, 10, 8))
  await vi.waitFor(() => expect(menu(wrapper).get('small').classes()).toContain('stale'))
})

test('su una chiavetta la riga sul telefono perso non c\'è; se la cartella scelta è già la sua, il nome basta', async () => {
  const { wrapper } = await start(['Reti'])
  await choose(wrapper, disk('SessionTracker', { onPhone: false, inside: false }))
  await has(wrapper, 'Nessun backup ancora')
  expect(row(wrapper, 'Cartella').get('small').text()).toBe('SessionTracker')
  expect(backup(wrapper).text()).not.toContain('Se perdi il telefono')
})

test('scelta la cartella, un messaggio dice dove andrà il backup; anche se è quella di prima', async () => {
  const { wrapper } = await start(['Reti'])
  const where = await choose(wrapper)
  await snack(wrapper, 'Il backup andrà nella cartella SessionTracker, in Documenti.')
  // Sparisce da solo: non c'è niente da toccare.
  expect(wrapper.get('.snackbar').find('button').exists()).toBe(false)

  useSnackbar().hide()
  fake.nextPick = where
  await row(wrapper, 'Cartella').trigger('click')
  await snack(wrapper, 'Il backup andrà nella cartella SessionTracker, in Documenti.')
})

test('se la cartella scelta è già la sua, il messaggio dice solo il nome', async () => {
  const { wrapper } = await start(['Reti'])
  await choose(wrapper, disk('SessionTracker', { inside: false }))
  await snack(wrapper, 'Il backup andrà nella cartella SessionTracker.')
})

test('selettore annullato: non cambia niente', async () => {
  const { wrapper, repo } = await start(['Reti'])
  fake.nextPick = null
  await tap(wrapper, 'Scegli la cartella')
  await settle()
  expect(backup(wrapper).find('.empty').exists()).toBe(true)
  expect(await repo.getSetting('folderJournal', null)).toBeNull()
  expect(fake.log).toEqual([])
  expect(useSnackbar().state.visible).toBe(false)
  expect(useBusy().work.value).toBeNull()
})

test('annullato a metà: il già copiato resta, la scritta resta uscendo e rientrando, e poi si completa', async () => {
  const { wrapper } = await start(['Reti', 'Fisica', 'Chimica'])
  await choose(wrapper)
  const second = lift()
  let n = 0
  fake.during = () => (++n === 2 ? second.wait : undefined)
  await tap(wrapper, 'Aggiorna backup')
  await has(wrapper, '2 di 3')
  await tap(wrapper, 'Annulla')
  second.go()
  await has(wrapper, 'Backup non finito: mancano 2 file.')
  expect(fake.read(INDEX)).toBeNull()
  await openFromMenu(wrapper, 'Note')
  await openFromMenu(wrapper, 'Backup')
  await has(wrapper, 'Backup non finito: mancano 2 file.')
  fake.during = null
  fake.log.length = 0
  await update(wrapper)
  expect(fake.log.filter(l => l.startsWith('copy '))).toHaveLength(2)
  await vi.waitFor(() => expect(backup(wrapper).text()).not.toContain('Backup non finito'))
})

test('interrotto quando ce n\'era già uno: quello di prima è ancora buono', async () => {
  const { wrapper, db } = await start(['Reti'])
  await choose(wrapper)
  await update(wrapper)
  await addPdf(db, 'Fisica')
  await has(wrapper, '1 file nuovo')
  const first = lift()
  fake.during = () => first.wait
  await tap(wrapper, 'Aggiorna backup')
  await has(wrapper, '1 di 1')
  await tap(wrapper, 'Annulla')
  first.go()
  await has(wrapper, 'Backup interrotto: manca 1 file. Quello di prima è ancora buono.')
})

test('spazio insufficiente: lo dice con i numeri, e la scritta resta', async () => {
  const { wrapper } = await start(['Reti'])
  fake.free.folder = 150e6
  await choose(wrapper)
  await tap(wrapper, 'Aggiorna backup')
  await has(wrapper, 'Spazio insufficiente: servono 201 MB, liberi 150 MB.')
  await openFromMenu(wrapper, 'Note')
  await openFromMenu(wrapper, 'Backup')
  await has(wrapper, 'Spazio insufficiente')
  fake.free.folder = 50e9
  await update(wrapper)
  await vi.waitFor(() => expect(backup(wrapper).text()).not.toContain('Spazio insufficiente'))
})

test.each([
  ['missing', "La cartella non si trova. Rimettila dov'era, o sceglila di nuovo."],
  ['denied', "L'app non può più usare la cartella: sceglila di nuovo."],
] as const)('cartella %s: lo dice, e il pulsante diventa «Scegli la cartella»', async (state, text) => {
  const { wrapper } = await start(['Reti'])
  const where = await choose(wrapper)
  await has(wrapper, 'Nessun backup ancora')
  where.state = state
  await tap(wrapper, 'Aggiorna backup')
  await has(wrapper, text)
  expect(button(backup(wrapper), 'Aggiorna backup')).toBeUndefined()
  expect(button(backup(wrapper), 'Scegli la cartella')).toBeTruthy()
  // Rimessa al suo posto, basta rientrare.
  where.state = 'ok'
  await openFromMenu(wrapper, 'Note')
  await openFromMenu(wrapper, 'Backup')
  await vi.waitFor(() => expect(button(backup(wrapper), 'Aggiorna backup')).toBeTruthy())
  expect(backup(wrapper).text()).not.toContain(text)
})

test('file che non entrano: messaggio, e i nomi restano nella schermata', async () => {
  const { wrapper } = await start(['Reti', 'Fisica'])
  fake.broken.set('Fisica.pdf', 'FAILED')
  await choose(wrapper)
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato, ma 1 file non è entrato.')
  await openFromMenu(wrapper, 'Note')
  await openFromMenu(wrapper, 'Backup')
  await has(wrapper, '1 file non è nel backup: «Fisica».')
  expect(backup(wrapper).text()).not.toContain('Tutti i file sono nella cartella.')
})

test('la cartella ritrovata in un altro posto: continua senza ricopiare', async () => {
  const { wrapper } = await start(['Reti'])
  const where = await choose(wrapper)
  await update(wrapper)
  where.state = 'missing'
  await tap(wrapper, 'Aggiorna backup')
  await has(wrapper, 'La cartella non si trova.')
  await choose(wrapper, { place: { name: 'Altrove', onPhone: true, inside: true }, items: where.items, state: 'ok' })
  await snack(wrapper, 'Cartella ritrovata.')
  await has(wrapper, 'SessionTracker, in Altrove')
  await has(wrapper, 'Ultimo backup: oggi')
  fake.log.length = 0
  await update(wrapper)
  expect(fake.log.filter(l => l.startsWith('copy '))).toEqual([])
})

test('primo backup interrotto, cartella spostata e scelta di nuovo: è riconosciuta, e nessun file è doppio', async () => {
  const { wrapper } = await start(['Reti', 'Fisica'])
  const where = await choose(wrapper)
  await has(wrapper, 'Nessun backup ancora')
  fake.during = () => void (where.items.size > 2 && (where.state = 'missing'))
  await tap(wrapper, 'Aggiorna backup')
  await has(wrapper, 'La cartella non si trova.')
  fake.during = null
  const moved = { ...where, state: 'ok' as const, place: { ...where.place, name: 'Altrove' } }
  await choose(wrapper, moved)
  await snack(wrapper, 'Cartella ritrovata.')
  await update(wrapper)
  expect(fake.paths(moved)).toEqual(['.nomedia', 'LEGGIMI.txt', 'Leggere/Fisica.pdf', 'Leggere/Reti.pdf', INDEX].sort())
})

test('la cartella di un\'altra installazione: lo dice con data e numero, e non ci scrive', async () => {
  const theirs = disk('Vecchio telefono')
  const one = await start(['Reti', 'Fisica'])
  await choose(one.wrapper, theirs)
  await update(one.wrapper)
  one.wrapper.unmount()
  useLayers().closeAll()
  fake.mineDisk = null
  const before = new Map(theirs.items)

  const { wrapper, repo } = await start(['Chimica'])
  await choose(wrapper, theirs)
  await vi.waitFor(() => expect(dialog(wrapper).text()).toContain("Qui c'è già un backup del 9 dicembre 2026, con 2 file. L'app non ci scrive sopra."))
  fake.nextPick = disk('Vuota')
  await button(dialog(wrapper), "Scegli un'altra").trigger('click')
  await has(wrapper, 'SessionTracker, in Vuota')
  expect(theirs.items).toEqual(before)
  expect((await repo.getSetting<FolderJournal | null>('folderJournal', null))?.files).toEqual({})
})

test('la cartella in uso, dove intanto ha scritto un altro telefono: non si aggiorna', async () => {
  const { wrapper } = await start(['Reti'])
  const where = await choose(wrapper)
  await update(wrapper)
  fake.write(INDEX, fake.read(INDEX)!.replace(/"writerId":"[^"]+"/, '"writerId":"altro"'))
  const before = new Map(where.items)
  await tap(wrapper, 'Aggiorna backup')
  await vi.waitFor(() => expect(dialog(wrapper).text()).toContain("Qui c'è già un backup"))
  fake.nextPick = null
  await button(dialog(wrapper), "Scegli un'altra").trigger('click')
  await settle()
  expect(where.items).toEqual(before)
})

test('una cartella vuota al posto di quella in uso: ricomincia da zero', async () => {
  const { wrapper, repo } = await start(['Reti'])
  await choose(wrapper)
  await update(wrapper)
  const old = await repo.getSetting<FolderJournal>('folderJournal', null as never)
  fake.nextPick = disk('Chiavetta', { onPhone: false })
  await row(wrapper, 'Cartella').trigger('click')
  await has(wrapper, 'SessionTracker, in Chiavetta')
  await has(wrapper, 'Nessun backup ancora')
  await has(wrapper, '1 file nuovo')
  const now = await repo.getSetting<FolderJournal>('folderJournal', null as never)
  expect(now.folderId).not.toBe(old.folderId)
  expect(now.writerId).toBe(old.writerId)
  await update(wrapper)
  expect(fake.read('Leggere/Reti.pdf')).toBe('contenuto di Reti')
})

test.each([
  ['{rotto', 'I dati di questo backup sono rovinati. I file non riservati si aprono dal gestore file.'],
  ['{"app":"SessionTracker-cartella","format":99}', "Questo backup è di una versione più recente: aggiorna l'app."],
])('un backup che non si legge (%#): lo dice e non diventa la cartella dell\'app', async (text, message) => {
  const { wrapper } = await start(['Reti'])
  const bad = disk('Rovinata')
  fake.write(INDEX, text, bad)
  await choose(wrapper, bad)
  await vi.waitFor(() => expect(dialog(wrapper).text()).toContain(message))
  await button(dialog(wrapper), 'Annulla').trigger('click')
  await settle()
  expect(backup(wrapper).find('.empty').exists()).toBe(true)
  expect(fake.mineDisk).toBeNull()
  expect(fake.paths(bad)).toEqual([INDEX])
})

test('l\'app svuotata: non aggiorna e propone di ripristinare', async () => {
  const { wrapper, db } = await start(['Reti'])
  const where = await choose(wrapper)
  await update(wrapper)
  const before = new Map(where.items)
  await db.documents.clear()
  await tap(wrapper, 'Aggiorna backup')
  await vi.waitFor(() => expect(dialog(wrapper).text()).toContain("L'app è vuota, ma nella cartella c'è un backup del 9 dicembre 2026, con 1 file. Aggiornandolo andrebbe perso."))
  await button(dialog(wrapper), 'Annulla').trigger('click')
  await settle()
  expect(where.items).toEqual(before)
})

test('se sparirebbe molto lo chiede: «Annulla» non tocca niente', async () => {
  const names = Array.from({ length: 12 }, (_, i) => `Dispensa ${i + 1}`)
  const { wrapper, db } = await start(['Reti', ...names])
  await choose(wrapper)
  await update(wrapper)
  await db.documents.bulkDelete(names)
  fake.log.length = 0
  await tap(wrapper, 'Aggiorna backup')
  await vi.waitFor(() => expect(dialog(wrapper).text()).toContain("Dalla cartella verranno tolti 12 file che non sono più nell'app."))
  expect(button(dialog(wrapper), 'Togli')).toBeTruthy()
  await button(dialog(wrapper), 'Annulla').trigger('click')
  await settle()
  expect(fake.log).toEqual([])
})

test('uscendo mentre copia si continua; intanto un import non parte e dice perché, e al contrario', async () => {
  const { wrapper } = await start(['Reti'])
  await choose(wrapper)
  const first = lift()
  fake.during = () => first.wait
  await tap(wrapper, 'Aggiorna backup')
  await has(wrapper, '1 di 1')
  await openFromMenu(wrapper, 'Immagini')
  await vi.waitFor(() => expect(fake.awake).toBe(false))
  await screen(wrapper, 'Immagini').get('.fab').trigger('click')
  await snack(wrapper, "C'è un backup in corso.")
  first.go()
  await snack(wrapper, 'Backup aggiornato.')

  const free = useBusy().claim('import')!
  await openFromMenu(wrapper, 'Backup')
  fake.log.length = 0
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, "Un'importazione è già in corso.")
  expect(fake.log).toEqual([])
  free()
})

test('un file o una nota già nella cartella, resi riservati: lo dice subito e conta quanti sono da proteggere', async () => {
  const { wrapper, db } = await start(['Reti'], async db => void (await putNoteRow(db, { id: 'n', title: 'Spesa', text: 'latte' })))
  await choose(wrapper)
  await update(wrapper)
  const makeReserved = async () => {
    await vi.waitFor(() => expect((sheet(wrapper).get('input').element as HTMLInputElement).value).not.toBe(''))
    await sheet(wrapper).get('[role=switch]').trigger('click')
    await vi.waitFor(() => expect(sheet(wrapper).get('[role=switch]').attributes('aria-checked')).toBe('true'))
    await button(sheet(wrapper), 'Salva').trigger('click')
  }
  const { useDocumentSheet, useNoteSheet } = await import('../../src/ui/sheets')
  useDocumentSheet().open('Reti', 'pdf')
  await settle(20)
  await makeReserved()
  await snack(wrapper, 'Nella cartella di backup resta in chiaro fino al prossimo aggiornamento.')
  await has(wrapper, '1 da proteggere')
  useSnackbar().hide()
  useNoteSheet().open('n')
  await settle(20)
  await makeReserved()
  await snack(wrapper, 'Nella cartella di backup resta in chiaro fino al prossimo aggiornamento.')
  await has(wrapper, '2 da proteggere')
  useSnackbar().hide()

  // Uno mai copiato non c'è, nella cartella: niente da dire.
  await addPdf(db, 'Nuovo')
  useDocumentSheet().open('Nuovo', 'pdf')
  await settle(20)
  await makeReserved()
  await settle()
  expect(wrapper.find('.snackbar.show').exists()).toBe(false)
})

test('nel browser: «Si usa dal telefono.»', async () => {
  env.folder = { ...fake.folder, available: () => false, mine: async () => null } as never
  const { wrapper } = await start(['Reti'])
  fake.nextPick = disk()
  await tap(wrapper, 'Scegli la cartella')
  await snack(wrapper, 'Si usa dal telefono.')
  expect(backup(wrapper).find('.empty').exists()).toBe(true)
})

test('Indietro chiude la schermata', async () => {
  const { wrapper } = await start()
  pressBack()
  await vi.waitFor(() => expect(stack()).toEqual([]))
  expect(wrapper.find('section[aria-label="Backup"].screen-leave-active').exists() || !wrapper.find('section[aria-label="Backup"]').exists()).toBe(true)
})

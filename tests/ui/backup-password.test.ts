/**
 * La password dei riservati nella schermata Backup (spec Backup §7.4): quando si chiede, il pannello, la chiave persa e il cambio.
 * La cartella è finta (fakeFolder.ts): il lucchetto finto porta scritta la password con cui si apre.
 */
import { nextTick } from 'vue'
import { enableAutoUnmount, type VueWrapper } from '@vue/test-utils'
import { INDEX } from '../../src/core/folderIndex'
import type { FolderJournal, Lock } from '../../src/core/folderPlan'
import { useBusy } from '../../src/ui/busy'
import { useLayers } from '../../src/ui/layers'
import { useSnackbar } from '../../src/ui/snackbar'
import { putDocumentRow, putNoteRow } from '../db/helpers'
import { type Disk, disk, fakeFolder, unseal } from './fakeFolder'
import { button, mountApp, openFromMenu, pressBack, screen, settle, stack } from './helpers'

const env = vi.hoisted(() => ({ folder: null as unknown as Record<string | symbol, unknown> }))
vi.mock('../../src/platform/backupFolder', async original => ({
  ...(await original<object>()),
  backupFolder: new Proxy({}, { get: (_, key) => env.folder[key] }),
}))
const lock = vi.hoisted(() => ({ lockAvailable: vi.fn(async () => true), unlock: vi.fn(async (_: string) => true), setSecureScreen: vi.fn(async (_: boolean) => {}) }))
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
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  useSnackbar().hide()
  vi.useRealTimers()
  vi.clearAllMocks()
})

const PROTECT = 'Proteggi i contenuti riservati del backup'
const backup = (w: VueWrapper) => screen(w, 'Backup')
const has = (w: VueWrapper, text: string) => vi.waitFor(() => expect(backup(w).text()).toContain(text))
const snack = (w: VueWrapper, text: string) => vi.waitFor(() => expect(w.get('.snackbar.show').text()).toContain(text))
const tap = async (w: VueWrapper, text: string) => {
  await vi.waitFor(() => expect(button(backup(w), text)).toBeTruthy())
  await button(backup(w), text).trigger('click')
}
/** Il pannello della password, quando c'è. */
const panel = async (w: VueWrapper, title: string) => {
  await vi.waitFor(() => expect(stack().at(-1)).toBe('passwordSheet'))
  await nextTick()
  const el = w.findAll('.sheet').at(-1)!
  expect(el.get('h2').text()).toBe(title)
  return el
}
type Panel = Awaited<ReturnType<typeof panel>>
const type = async (p: Panel, ...texts: string[]) => {
  const fields = p.findAll('input')
  for (const [i, text] of texts.entries()) await fields[i].setValue(text)
}
const enabled = (p: Panel, text: string) => button(p, text).attributes('disabled') === undefined
const journalOf = (repo: { getSetting<T>(k: 'folderJournal', d: T): Promise<T> }) => repo.getSetting<FolderJournal>('folderJournal', null as never)
/** La password con cui si apre un lucchetto finto. */
const opens = async (l: Lock, password: string) => fake.folder.unlock(l, password).then(() => true, () => false)
const lockIn = (d: Disk | null = fake.mineDisk): Lock => JSON.parse(fake.read(INDEX, d)!).lock

/** Un PDF riservato e uno no, con la cartella già scelta. */
async function start() {
  const app = await mountApp(async db => {
    for (const [name, reserved] of [['Reti', false], ['Paga', true]] as const) {
      fake.app.set(`${name}.pdf`, `contenuto di ${name}`)
      await putDocumentRow(db, { id: name, name, fileName: `${name}.pdf`, reserved })
    }
  })
  await openFromMenu(app.wrapper, 'Backup')
  fake.nextPick = disk('Documenti')
  await tap(app.wrapper, 'Scegli la cartella')
  await has(app.wrapper, 'Nessun backup ancora')
  return app
}
/** Il primo backup, con la password «cavallo blu». */
async function done() {
  const app = await start()
  await tap(app.wrapper, 'Aggiorna backup')
  const p = await panel(app.wrapper, 'Password per i riservati')
  await type(p, 'cavallo blu', 'cavallo blu')
  await button(p, 'Salva').trigger('click')
  await snack(app.wrapper, 'Backup aggiornato.')
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  useSnackbar().hide()
  lock.unlock.mockClear()
  fake.log.length = 0
  return app
}

test('primo riservato: prima l\'impronta, poi la password; la seconda volta non chiede più niente', async () => {
  const { wrapper } = await start()
  expect(backup(wrapper).text()).not.toContain('Cambia password')
  await tap(wrapper, 'Aggiorna backup')
  const p = await panel(wrapper, 'Password per i riservati')
  expect(lock.unlock).toHaveBeenCalledWith(PROTECT)
  expect(p.text()).toContain('Nella cartella, i contenuti riservati si aprono solo con questa password.')
  expect(p.text()).toContain('Se la perdi, nessuno può recuperarla: scrivila in un posto sicuro.')
  await type(p, 'cavallo blu', 'cavallo blu')
  await button(p, 'Salva').trigger('click')
  await snack(wrapper, 'Backup aggiornato.')
  await has(wrapper, 'Cambia password')
  expect(await opens(lockIn(), 'cavallo blu')).toBe(true)
  lock.unlock.mockClear()
  useSnackbar().hide()
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato.')
  expect(lock.unlock).not.toHaveBeenCalled()
})

test('chi non ha niente di riservato non vede la password', async () => {
  const { wrapper, db } = await start()
  await db.documents.delete('Paga')
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato.')
  expect(lock.unlock).not.toHaveBeenCalled()
  expect(backup(wrapper).text()).not.toContain('Cambia password')
})

test('impronta negata: il backup non parte', async () => {
  const { wrapper } = await start()
  fake.log.length = 0
  lock.unlock.mockResolvedValueOnce(false)
  await tap(wrapper, 'Aggiorna backup')
  await vi.waitFor(() => expect(lock.unlock).toHaveBeenCalled())
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  expect(fake.log).toEqual([])
  expect(stack()).toEqual(['backup'])
})

test.each<[string, (w: VueWrapper) => unknown]>([
  ['«Annulla»', async w => button(await panel(w, 'Password per i riservati'), 'Annulla').trigger('click')],
  ['Indietro', async () => pressBack()],
  ['il velo', w => w.get('.password-scrim').trigger('click')],
  ['un\'altra voce del menù', () => useLayers().closeAll()],
])('chiuso il pannello con %s: il backup non parte e il lavoro si libera', async (_, close) => {
  const { wrapper } = await start()
  fake.log.length = 0
  await tap(wrapper, 'Aggiorna backup')
  await panel(wrapper, 'Password per i riservati')
  expect(useBusy().work.value).toBe('backup')
  await close(wrapper)
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  expect(fake.log).toEqual([])
  expect(stack()).not.toContain('passwordSheet')
})

test('fuori dall\'app più di un minuto con il pannello aperto: si chiude, e il lavoro si libera', async () => {
  const { wrapper } = await start()
  await tap(wrapper, 'Aggiorna backup')
  await panel(wrapper, 'Password per i riservati')
  const at = Date.now()
  const state = vi.spyOn(document, 'visibilityState', 'get')
  const clock = vi.spyOn(Date, 'now')
  state.mockReturnValue('hidden')
  clock.mockReturnValue(at)
  document.dispatchEvent(new Event('visibilitychange'))
  state.mockReturnValue('visible')
  clock.mockReturnValue(at + 61_000)
  document.dispatchEvent(new Event('visibilitychange'))
  clock.mockRestore()
  state.mockRestore()
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  expect(stack()).toEqual(['backup'])
})

test('almeno 8 caratteri, uguali; l\'occhio; schermo protetto finché è aperto', async () => {
  const { wrapper } = await start()
  await tap(wrapper, 'Aggiorna backup')
  const p = await panel(wrapper, 'Password per i riservati')
  await vi.waitFor(() => expect(lock.setSecureScreen).toHaveBeenLastCalledWith(true))
  expect(enabled(p, 'Salva')).toBe(false)
  await type(p, '1234567', '1234567')
  expect(enabled(p, 'Salva')).toBe(false)
  expect(p.get('.field-help').text()).toBe('Almeno 8 caratteri')
  await type(p, '12345678', '1234567x')
  expect(enabled(p, 'Salva')).toBe(false)
  expect(p.get('.field-help').text()).toBe('Le due password sono diverse')
  await type(p, '12345678', '12345678')
  expect(enabled(p, 'Salva')).toBe(true)

  const [first] = p.findAll('input')
  expect(first.attributes('type')).toBe('password')
  await p.get('[aria-label="Mostra la password"]').trigger('click')
  expect(first.attributes('type')).toBe('text')
  await p.get('[aria-label="Nascondi la password"]').trigger('click')
  expect(first.attributes('type')).toBe('password')
  await button(p, 'Annulla').trigger('click')
  await vi.waitFor(() => expect(lock.setSecureScreen).toHaveBeenLastCalledWith(false))
})

test('il telefono ha perso la chiave: chiede la password di prima; sbagliata lo dice, giusta continua senza ricopiare', async () => {
  const { wrapper } = await done()
  fake.loseKey()
  await tap(wrapper, 'Aggiorna backup')
  const p = await panel(wrapper, 'Password dei riservati')
  await type(p, 'cavallo rosso')
  await button(p, 'Continua').trigger('click')
  await vi.waitFor(() => expect(p.get('.field-help').text()).toBe('Password sbagliata.'))
  expect(stack()).toContain('passwordSheet')
  await type(p, 'cavallo blu')
  await button(p, 'Continua').trigger('click')
  await snack(wrapper, 'Backup aggiornato.')
  expect(fake.log.filter(l => l.startsWith('copy '))).toEqual([])
  expect(fake.keptKey).toBe(lockIn().keyId)
})

test('«Non la ricordo»: impronta, password nuova, e i riservati si ricopiano', async () => {
  const { wrapper } = await done()
  const old = lockIn()
  fake.loseKey()
  await tap(wrapper, 'Aggiorna backup')
  await button(await panel(wrapper, 'Password dei riservati'), 'Non la ricordo').trigger('click')
  await vi.waitFor(() => expect(lock.unlock).toHaveBeenCalledWith(PROTECT))
  const p = await panel(wrapper, 'Password per i riservati')
  await type(p, 'gatto verde', 'gatto verde')
  await button(p, 'Salva').trigger('click')
  await snack(wrapper, 'Backup aggiornato.')
  expect(lockIn().keyId).not.toBe(old.keyId)
  expect(await opens(lockIn(), 'gatto verde')).toBe(true)
  const copied = fake.log.filter(l => l.startsWith('copy '))
  expect(copied).toHaveLength(1)
  const path = copied[0].slice(5)
  expect(unseal(fake.read(path)!, path, lockIn().keyId)).toBe('contenuto di Paga')
})

const changeTo = async (w: VueWrapper, password: string) => {
  await backup(w).findAll('.set-row').find(r => r.text().includes('Cambia password'))!.trigger('click')
  const p = await panel(w, 'Nuova password')
  await type(p, password, password)
  await button(p, 'Salva').trigger('click')
}

test('cambia password: impronta, vale subito nella cartella, e i file non si rifanno', async () => {
  const { wrapper, repo } = await done()
  const old = lockIn()
  await changeTo(wrapper, 'gatto verde')
  await snack(wrapper, 'Password cambiata.')
  expect(lock.unlock).toHaveBeenCalledWith('Cambia la password del backup')
  expect(lockIn().keyId).toBe(old.keyId)
  expect(await opens(lockIn(), 'gatto verde')).toBe(true)
  expect(await opens(lockIn(), 'cavallo blu')).toBe(false)
  expect((await journalOf(repo)).lock).toEqual(lockIn())
  expect(fake.log.some(l => l.startsWith('copy ') || l.startsWith('seal '))).toBe(false)
})

test('cambia password con l\'impronta negata: niente pannello', async () => {
  const { wrapper } = await done()
  lock.unlock.mockResolvedValueOnce(false)
  await backup(wrapper).findAll('.set-row').find(r => r.text().includes('Cambia password'))!.trigger('click')
  await settle()
  expect(stack()).toEqual(['backup'])
  expect(useBusy().work.value).toBeNull()
})

test('cambia password, ma la cartella sparisce: non cambia niente e lo dice', async () => {
  const { wrapper, repo } = await done()
  const old = (await journalOf(repo)).lock
  fake.die(1, 'before')
  await changeTo(wrapper, 'gatto verde')
  await snack(wrapper, 'La password non è cambiata.')
  await has(wrapper, 'La cartella non si trova.')
  expect((await journalOf(repo)).lock).toEqual(old)
  fake.revive()
  expect(await opens(lockIn(), 'cavallo blu')).toBe(true)
})

test('cambia password senza più la chiave: prima quella di prima, poi la nuova', async () => {
  const { wrapper } = await done()
  fake.loseKey()
  await backup(wrapper).findAll('.set-row').find(r => r.text().includes('Cambia password'))!.trigger('click')
  const p = await panel(wrapper, 'Password dei riservati')
  await type(p, 'cavallo blu')
  await button(p, 'Continua').trigger('click')
  await vi.waitFor(() => expect(wrapper.findAll('.sheet').at(-1)!.get('h2').text()).toBe('Nuova password'))
  const next = await panel(wrapper, 'Nuova password')
  await type(next, 'gatto verde', 'gatto verde')
  await button(next, 'Salva').trigger('click')
  await snack(wrapper, 'Password cambiata.')
  expect(await opens(lockIn(), 'gatto verde')).toBe(true)
})

test('cambia password senza la chiave e senza ricordarla: ne nasce una nuova e il backup si rifà', async () => {
  const { wrapper } = await done()
  fake.loseKey()
  await backup(wrapper).findAll('.set-row').find(r => r.text().includes('Cambia password'))!.trigger('click')
  await button(await panel(wrapper, 'Password dei riservati'), 'Non la ricordo').trigger('click')
  await vi.waitFor(() => expect(wrapper.findAll('.sheet').at(-1)!.get('h2').text()).toBe('Password per i riservati'))
  const p = await panel(wrapper, 'Password per i riservati')
  await type(p, 'gatto verde', 'gatto verde')
  await button(p, 'Salva').trigger('click')
  await snack(wrapper, 'Backup aggiornato.')
  expect(await opens(lockIn(), 'gatto verde')).toBe(true)
  expect(lock.unlock).toHaveBeenCalledTimes(1)
})

test('chiave nuova mai arrivata nella cartella: cambiando password non si mette sopra quella che apre i dati di adesso', async () => {
  const { wrapper, repo } = await done()
  const old = lockIn()
  fake.loseKey()
  fake.free.folder = 0
  await tap(wrapper, 'Aggiorna backup')
  await button(await panel(wrapper, 'Password dei riservati'), 'Non la ricordo').trigger('click')
  const p = await panel(wrapper, 'Password per i riservati')
  await type(p, 'gatto verde', 'gatto verde')
  await button(p, 'Salva').trigger('click')
  await vi.waitFor(async () => expect((await journalOf(repo)).lock!.keyId).not.toBe(old.keyId))
  await vi.waitFor(() => expect(useBusy().work.value).toBeNull())
  await changeTo(wrapper, 'topo giallo')
  await snack(wrapper, 'Password cambiata.')
  expect(lockIn()).toEqual(old)
  expect(await opens((await journalOf(repo)).lock!, 'topo giallo')).toBe(true)
})

test('una cartella nuova tiene la stessa password, senza chiederla', async () => {
  const { wrapper } = await done()
  fake.nextPick = disk('Chiavetta')
  await backup(wrapper).findAll('.set-row').find(r => r.text().includes('Cartella'))!.trigger('click')
  await has(wrapper, 'SessionTracker, in Chiavetta')
  await tap(wrapper, 'Aggiorna backup')
  await snack(wrapper, 'Backup aggiornato.')
  expect(lock.unlock).not.toHaveBeenCalled()
  expect(await opens(lockIn(), 'cavallo blu')).toBe(true)
})

test('una nota resa riservata mentre copia fa chiedere la password; annullando, il backup resta interrotto', async () => {
  const { wrapper, db } = await start()
  await db.documents.delete('Paga')
  await putNoteRow(db, { id: 'n', title: 'Spesa' })
  fake.during = () => void db.notes.update('n', { reserved: true })
  await tap(wrapper, 'Aggiorna backup')
  await button(await panel(wrapper, 'Password per i riservati'), 'Annulla').trigger('click')
  await has(wrapper, 'Backup non finito.')
  expect(fake.read(INDEX)).toBeNull()
})

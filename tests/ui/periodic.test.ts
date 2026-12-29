/**
 * Le task periodiche nell'interfaccia (spec task periodici §7.1, §7.2, §7.6): l'interruttore e la ripetizione nel pannello, le righe di
 * Giornata e Più avanti, le azioni, le snackbar con «Annulla», il pallino del menù. Oggi è mercoledì 9 dicembre 2026; gli avvisi sono finti.
 */
import { nextTick } from 'vue'
import { enableAutoUnmount, mount, type DOMWrapper, type VueWrapper } from '@vue/test-utils'
import App from '../../src/App.vue'
import type { RepeatChoice } from '../../src/core/repeat'
import type { Repo } from '../../src/db/repo'
import { useLayers } from '../../src/ui/layers'
import { RepoKey } from '../../src/ui/repo'
import { useSnackbar } from '../../src/ui/snackbar'
import { putTask } from '../db/helpers'
import { DAILY, day, MONTHLY, WEEKLY } from '../db/periodicHelpers'
import { button, chip, mountApp, openFromMenu, openNew, screen, sheet } from './helpers'

const env = vi.hoisted(() => ({
  notificationsAllowed: vi.fn(async () => true),
  requestNotifications: vi.fn(async () => true),
  dndAllowed: vi.fn(async () => false),
  openDndSettings: vi.fn(async () => {}),
}))
vi.mock('../../src/platform/reminders', () => ({
  scheduleReminders: vi.fn(async () => true),
  onReminderTapped: () => () => {},
  ensureChannel: vi.fn(async () => {}),
  openNotificationSettings: vi.fn(async () => {}),
  ...env,
}))

enableAutoUnmount(afterEach)
afterEach(() => {
  useLayers().closeAll()
  useSnackbar().hide()
  vi.clearAllMocks()
  env.notificationsAllowed.mockResolvedValue(true)
  env.requestNotifications.mockResolvedValue(true)
})

const TODAY = '2026-12-09'
const empty = async () => {}
const later = (w: VueWrapper) => screen(w, 'Più avanti')
const inDay = (w: VueWrapper) => screen(w, 'Giornata')
type Area = Pick<DOMWrapper<Element>, 'findAll'>
const rowIn = (s: Area, title: string) => s.findAll('.row').find(r => r.get('.headline').text() === title) as DOMWrapper<HTMLElement>
/** Le parti della riga di supporto, senza il nome dell'icona. */
const metas = (row: DOMWrapper<Element>) => row.findAll('.meta').map(m => m.text().replace(/^[a-z_]+(?=[A-ZÀ-Ú])/, ''))
const toggleOf = (w: VueWrapper, name: string) => sheet(w).findAll('[role="switch"]').find(s => s.text().startsWith(name)) as DOMWrapper<HTMLElement>
const actions = (w: VueWrapper) => sheet(w).findAll('.act').map(a => a.text().replace(/^[a-z_]+(?=[A-Z])/, ''))
const act = (w: VueWrapper, name: string) => sheet(w).findAll('.act').find(a => a.text().endsWith(name))!.trigger('click')
const snack = (w: VueWrapper, text: string) => vi.waitFor(() => expect(w.get('.snackbar.show, .snackbar').text()).toContain(text))
const undo = (w: VueWrapper) => w.get('.snack-action').trigger('click')
/** Le chip accese del pannello, senza la spunta e le icone. */
const pressed = (w: VueWrapper) => sheet(w).findAll('.chip[aria-pressed="true"]').map(c => c.text().replace(/^check/, ''))
const add = async (repo: Repo, over: { title?: string; due?: string; repeat?: RepeatChoice; important?: boolean } = {}) =>
  (await repo.addPeriodic({ title: 'Palestra', categoryId: null, due: TODAY, important: false, repeat: MONTHLY, ...over })).task

/** L'app riaperta sullo stesso database. */
const mountAgain = async (repo: Repo): Promise<VueWrapper> => {
  const w = mount(App, { attachTo: document.body, global: { provide: { [RepoKey as symbol]: repo } } })
  await nextTick()
  return w
}

async function openRow(w: VueWrapper, s: Area, title: string): Promise<void> {
  await vi.waitFor(() => expect(rowIn(s, title)).toBeDefined())
  await rowIn(s, title).get('.row-main').trigger('click')
  await vi.waitFor(() => expect((sheet(w).get('.field input').element as HTMLInputElement).value).toBe(title))
  await nextTick()
}

test('nuova da Più avanti: «Periodica» propone oggi e ogni mese; salvata, sta in Più avanti e in Giornata', async () => {
  const { wrapper, repo } = await mountApp(empty)
  await openFromMenu(wrapper, 'Più avanti')
  await later(wrapper).get('.fab').trigger('click')
  await sheet(wrapper).get('.field input').setValue('Palestra')
  expect(sheet(wrapper).find('.repeat-box').exists()).toBe(false)
  // sta sotto la scadenza e sopra «Importante»
  expect(sheet(wrapper).findAll('[role="switch"]').map(s => s.text())).toEqual(['Periodica', 'Importante'])
  await toggleOf(wrapper, 'Periodica').trigger('click')
  expect(pressed(wrapper)).toEqual(['Oggi', 'Mese', 'Dalla scadenza'])
  expect(sheet(wrapper).findAll('.label').map(l => l.text())).toEqual(['Categoria', 'Prossima scadenza', 'Ripetizione', 'La volta dopo si conta'])
  expect(sheet(wrapper).get('.example').text()).toBe('Se la completi oggi, torna il 9 gen.')
  await button(sheet(wrapper), 'Salva').trigger('click')
  await vi.waitFor(() => expect(metas(rowIn(later(wrapper), 'Palestra'))).toEqual(['Ogni mese', 'Scade oggi']))
  await vi.waitFor(() => expect(rowIn(later(wrapper), 'Palestra').get('.in-day').text()).toBe('In giornata'))
  expect(rowIn(later(wrapper), 'Palestra').find('.btn').exists()).toBe(false)
  await vi.waitFor(() => expect(metas(rowIn(inDay(wrapper), 'Palestra'))).toEqual(['Ogni mese', 'Scade oggi']))
  expect((await repo.laterTasks())[0].repeat).toEqual({ ...MONTHLY, day: 9 })
})

test('«Ogni…»: numero da 2 a 99, unità e da quando si conta; l\'esempio segue le scelte', async () => {
  const { wrapper, repo } = await mountApp(empty)
  await openNew(wrapper)
  await sheet(wrapper).get('.field input').setValue('Filtro')
  await toggleOf(wrapper, 'Periodica').trigger('click')
  await chip(wrapper, 'Settimana').trigger('click')
  expect(sheet(wrapper).get('.example').text()).toBe('Se la completi oggi, torna il 16 dic.')
  await chip(wrapper, 'Ogni…').trigger('click')
  const number = () => sheet(wrapper).get('.every output').text()
  const less = sheet(wrapper).get('[aria-label="Meno"]')
  const more = sheet(wrapper).get('[aria-label="Più"]')
  expect(number()).toBe('2')
  expect(less.attributes('disabled')).toBeDefined()
  await more.trigger('click')
  expect(number()).toBe('3')
  await chip(wrapper, 'giorni').trigger('click')
  await chip(wrapper, 'Da quando la completo').trigger('click')
  expect(sheet(wrapper).get('.example').text()).toBe('Se la completi oggi, torna sab 12.')
  for (let i = 0; i < 96; i++) await more.trigger('click')
  expect(number()).toBe('99')
  expect(more.attributes('disabled')).toBeDefined()
  await less.trigger('click')
  await button(sheet(wrapper), 'Salva').trigger('click')
  await vi.waitFor(async () => expect((await repo.laterTasks())[0]?.repeat).toEqual({ every: 98, unit: 'day', from: 'done', day: 9 }))
  // riaperta, «Ogni…» è ancora scelto con il suo numero
  await openRow(wrapper, inDay(wrapper), 'Filtro')
  expect(pressed(wrapper)).toEqual(['Oggi', 'Ogni…', 'giorni', 'Da quando la completo'])
  expect(number()).toBe('98')
  await chip(wrapper, 'Anno').trigger('click')
  expect(sheet(wrapper).find('.every').exists()).toBe(false)
  expect(sheet(wrapper).get('.example').text()).toBe('Se la completi oggi, torna il 9 dic 2027.')
})

test('la scadenza di una periodica si cambia ma non si toglie; spenta, si può togliere', async () => {
  const { wrapper } = await mountApp(empty)
  await openNew(wrapper)
  await toggleOf(wrapper, 'Periodica').trigger('click')
  await chip(wrapper, 'Domani').trigger('click')
  await chip(wrapper, 'Domani').trigger('click')
  expect(chip(wrapper, 'Domani').attributes('aria-pressed')).toBe('true')
  await toggleOf(wrapper, 'Periodica').trigger('click')
  expect(sheet(wrapper).findAll('.label').at(-1)!.text()).toBe('Scadenza')
  await chip(wrapper, 'Domani').trigger('click')
  expect(chip(wrapper, 'Domani').attributes('aria-pressed')).toBe('false')
})

test('accesa e spenta su una task senza scadenza: resta senza; una data scelta a mano invece resta', async () => {
  const { wrapper } = await mountApp(empty)
  await openNew(wrapper)
  const today = () => chip(wrapper, 'Oggi').attributes('aria-pressed')
  await toggleOf(wrapper, 'Periodica').trigger('click')
  expect(today()).toBe('true')
  await toggleOf(wrapper, 'Periodica').trigger('click')
  expect(today()).toBe('false')
  await toggleOf(wrapper, 'Periodica').trigger('click')
  await chip(wrapper, 'Domani').trigger('click')
  await chip(wrapper, 'Oggi').trigger('click')
  await toggleOf(wrapper, 'Periodica').trigger('click')
  expect(today()).toBe('true')
})

test('chip «Oggi» per ogni task; di domenica il lunedì non raddoppia «Domani»', async () => {
  const { wrapper, repo } = await mountApp(empty, () => new Date(2026, 11, 13, 10))
  await openNew(wrapper)
  const chips = () => sheet(wrapper).findAll('.chips').at(-1)!.findAll('.chip').map(c => c.text().replace(/^(check|calendar_month)/, ''))
  expect(chips()).toEqual(['Oggi', 'Domani', 'Scegli data'])
  await sheet(wrapper).get('.field input').setValue('Spesa')
  await chip(wrapper, 'Oggi').trigger('click')
  await button(sheet(wrapper), 'Salva').trigger('click')
  await vi.waitFor(async () => expect((await repo.dayEntries('2026-12-13'))[0]?.task.due).toBe('2026-12-13'))
})

test('la spunta dice quando torna, e «Annulla» rimette tutto', async () => {
  const { wrapper, repo } = await mountApp(empty)
  const task = await add(repo)
  await vi.waitFor(() => expect(rowIn(inDay(wrapper), 'Palestra')).toBeDefined())
  await rowIn(inDay(wrapper), 'Palestra').get('.check').trigger('click')
  await snack(wrapper, 'Fatta. Torna il 9 gen')
  expect(await day(repo, TODAY)).toEqual(['☑ Palestra'])
  // fatta tiene solo la categoria, come ogni task: qui niente
  await vi.waitFor(() => expect(metas(rowIn(inDay(wrapper), 'Palestra'))).toEqual([]))
  await undo(wrapper)
  await vi.waitFor(async () => expect((await repo.getTask(task.id))?.due).toBe(TODAY))
  expect(await day(repo, TODAY)).toEqual(['☐ Palestra'])
})

test('spuntata nella tab di ieri: «Fatta martedì. Torna oggi»', async () => {
  let now = new Date(2026, 11, 8, 10)
  const { wrapper, repo } = await mountApp(async () => {}, () => now)
  await add(repo, { due: '2026-12-08', repeat: DAILY })
  now = new Date(2026, 11, 9, 10)
  await repo.runRollover()
  // la Giornata è ancora quella dell'8: si riapre sul giorno nuovo
  wrapper.unmount()
  const again = await mountAgain(repo)
  await again.findAll('[role=tab]')[1].trigger('click')
  await vi.waitFor(() => expect(rowIn(inDay(again), 'Palestra')).toBeDefined())
  await rowIn(inDay(again), 'Palestra').get('.check').trigger('click')
  await snack(again, 'Fatta martedì. Torna oggi')
  expect([await day(repo, '2026-12-08'), await day(repo, TODAY)]).toEqual([['☑ Palestra'], ['☐ Palestra']])
})

describe('il pannello di una periodica', () => {
  test('scaduta o per oggi: «Salta questa volta», anche da Più avanti, con la doppia freccia', async () => {
    const { wrapper, repo } = await mountApp(empty)
    const task = await add(repo)
    await openRow(wrapper, inDay(wrapper), 'Palestra')
    await vi.waitFor(() => expect(actions(wrapper)).toEqual(['Salta questa volta', 'Elimina la periodica']))
    expect(sheet(wrapper).get('.act .ms').text()).toBe('keyboard_double_arrow_right')
    await act(wrapper, 'Salta questa volta')
    await snack(wrapper, 'Saltata. Torna il 9 gen')
    expect(await day(repo, TODAY)).toEqual([])
    await undo(wrapper)
    await vi.waitFor(async () => expect((await repo.getTask(task.id))?.due).toBe(TODAY))
    await openFromMenu(wrapper, 'Più avanti')
    await openRow(wrapper, later(wrapper), 'Palestra')
    await vi.waitFor(() => expect(actions(wrapper)).toEqual(['Salta questa volta', 'Elimina la periodica']))
  })

  test('portata in anticipo: «Porta in oggi», poi «Rimanda a Più avanti»', async () => {
    const { wrapper, repo } = await mountApp(empty)
    await add(repo, { due: '2026-12-11' })
    await openFromMenu(wrapper, 'Più avanti')
    await openRow(wrapper, later(wrapper), 'Palestra')
    await vi.waitFor(() => expect(actions(wrapper)).toEqual(['Porta in oggi', 'Elimina la periodica']))
    await act(wrapper, 'Porta in oggi')
    await snack(wrapper, 'Portata in oggi')
    await vi.waitFor(() => expect(rowIn(later(wrapper), 'Palestra').find('.in-day').exists()).toBe(true))
    await openRow(wrapper, inDay(wrapper), 'Palestra')
    await vi.waitFor(() => expect(actions(wrapper)).toEqual(['Rimanda a Più avanti', 'Elimina la periodica']))
    await act(wrapper, 'Rimanda a Più avanti')
    await snack(wrapper, 'Spostata in Più avanti')
    expect(await day(repo, TODAY)).toEqual([])
    expect((await repo.laterTasks())[0].due).toBe('2026-12-11')
  })

  test('una task normale non ha mai «Salta questa volta»', async () => {
    const { wrapper, repo } = await mountApp(empty)
    await repo.addTask({ title: 'In giornata', categoryId: null, due: TODAY, important: true }, { day: TODAY })
    await repo.addTask({ title: 'Lontana', categoryId: null, due: TODAY, important: false }, 'later')
    await openRow(wrapper, inDay(wrapper), 'In giornata')
    expect(actions(wrapper)).toEqual(['Rimanda a Più avanti', 'Elimina'])
    useLayers().closeAll()
    await openFromMenu(wrapper, 'Più avanti')
    await openRow(wrapper, later(wrapper), 'Lontana')
    expect(actions(wrapper)).toEqual(['Porta in oggi', 'Elimina'])
  })

  test('«Fatta l\'ultima volta» solo dopo la prima; elimina manda via la periodica e la volta', async () => {
    const { wrapper, repo } = await mountApp(empty)
    await add(repo, { repeat: DAILY })
    await openRow(wrapper, inDay(wrapper), 'Palestra')
    await vi.waitFor(() => expect(toggleOf(wrapper, 'Periodica').attributes('aria-checked')).toBe('true'))
    expect(sheet(wrapper).find('.last-done').exists()).toBe(false)
    useLayers().closeAll()
    await repo.setDone((await repo.dayEntries(TODAY))[0].id, true)
    await openFromMenu(wrapper, 'Più avanti')
    await openRow(wrapper, later(wrapper), 'Palestra')
    await vi.waitFor(() => expect(sheet(wrapper).get('.last-done').text()).toBe("Fatta l'ultima volta: oggi"))
    await act(wrapper, 'Elimina la periodica')
    await snack(wrapper, 'Periodica eliminata')
    expect(await repo.laterTasks()).toEqual([])
    expect(await day(repo, TODAY)).toEqual(['☑ Palestra'])
  })

  test('una volta già fatta ha il pannello ridotto, e cambia solo lei', async () => {
    const { wrapper, repo } = await mountApp(empty)
    await add(repo)
    await repo.setDone((await repo.dayEntries(TODAY))[0].id, true)
    await openRow(wrapper, inDay(wrapper), 'Palestra')
    await vi.waitFor(() => expect(sheet(wrapper).text()).toContain('Fa parte di una periodica. Ripetizione e scadenza si cambiano da Più avanti.'))
    expect(sheet(wrapper).findAll('[role="switch"]')).toHaveLength(0)
    expect(sheet(wrapper).findAll('.label').map(l => l.text())).toEqual(['Categoria'])
    expect(actions(wrapper)).toEqual(['Elimina'])
    await sheet(wrapper).get('.field input').setValue('Piscina')
    await button(sheet(wrapper), 'Salva').trigger('click')
    await vi.waitFor(async () => expect(await day(repo, TODAY)).toEqual(['☑ Piscina']))
    expect((await repo.laterTasks())[0].title).toBe('Palestra')
  })

  test('data futura scelta dalla Giornata: «In Più avanti: torna …», con «Annulla»', async () => {
    const { wrapper, repo } = await mountApp(empty)
    await add(repo)
    await openRow(wrapper, inDay(wrapper), 'Palestra')
    await vi.waitFor(() => expect(pressed(wrapper)).toContain('Oggi'))
    await chip(wrapper, 'Domani').trigger('click')
    await button(sheet(wrapper), 'Salva').trigger('click')
    await snack(wrapper, 'In Più avanti: torna domani')
    expect(await day(repo, TODAY)).toEqual([])
    await undo(wrapper)
    await vi.waitFor(async () => expect(await day(repo, TODAY)).toEqual(['☐ Palestra']))
  })

  test('nuova dalla Giornata con la scadenza futura: sta solo in Più avanti, e lo dice; «Annulla» la toglie', async () => {
    const { wrapper, repo } = await mountApp(empty)
    await openNew(wrapper)
    await sheet(wrapper).get('.field input').setValue('Palestra')
    await toggleOf(wrapper, 'Periodica').trigger('click')
    await chip(wrapper, 'Lun 14').trigger('click')
    await button(sheet(wrapper), 'Salva').trigger('click')
    await snack(wrapper, 'In Più avanti: torna lun 14')
    expect(await day(repo, TODAY)).toEqual([])
    await undo(wrapper)
    await vi.waitFor(async () => expect(await repo.laterTasks()).toEqual([]))
  })

  test('spenta dalla Giornata resta una task normale', async () => {
    const { wrapper, repo } = await mountApp(empty)
    await add(repo)
    await openRow(wrapper, inDay(wrapper), 'Palestra')
    await vi.waitFor(() => expect(toggleOf(wrapper, 'Periodica').attributes('aria-checked')).toBe('true'))
    await toggleOf(wrapper, 'Periodica').trigger('click')
    await button(sheet(wrapper), 'Salva').trigger('click')
    await vi.waitFor(async () => expect(await repo.laterTasks()).toEqual([]))
    await vi.waitFor(() => expect(metas(rowIn(inDay(wrapper), 'Palestra'))).toEqual(['Scade oggi']))
  })

  test('Review Focus 5: aperta prima di mezzanotte e salvata dopo, senza toccare la data: la serie non si sposta', async () => {
    let now = new Date(2026, 11, 9, 23, 59)
    const { wrapper, repo } = await mountApp(empty, () => now)
    const task = await add(repo, { repeat: WEEKLY })
    await openRow(wrapper, inDay(wrapper), 'Palestra')
    await vi.waitFor(() => expect(toggleOf(wrapper, 'Periodica').attributes('aria-checked')).toBe('true'))
    now = new Date(2026, 11, 16, 0, 1)
    await sheet(wrapper).get('.field input').setValue('Corsa')
    await button(sheet(wrapper), 'Salva').trigger('click')
    await vi.waitFor(async () => expect((await repo.getTask(task.id))?.title).toBe('Corsa'))
    expect(await repo.getTask(task.id)).toMatchObject({ due: TODAY, repeat: { ...WEEKLY, day: 9 } })
  })
})

describe('le notifiche', () => {
  test('accendere «Periodica» le chiede; negate, l\'interruttore resta acceso e lo dice', async () => {
    env.notificationsAllowed.mockResolvedValue(false)
    env.requestNotifications.mockResolvedValue(false)
    const { wrapper } = await mountApp(empty)
    await openNew(wrapper)
    await toggleOf(wrapper, 'Periodica').trigger('click')
    await vi.waitFor(() => expect(sheet(wrapper).get('.switch-help').text()).toBe("Notifiche spente: attivale per ricevere l'avviso"))
    expect(env.requestNotifications).toHaveBeenCalledTimes(1)
    expect(toggleOf(wrapper, 'Periodica').attributes('aria-checked')).toBe('true')
    // spenta, l'avviso sulle notifiche se ne va
    await toggleOf(wrapper, 'Periodica').trigger('click')
    expect(sheet(wrapper).find('.switch-help').exists()).toBe(false)
  })

  test('il dialog di «Non disturbare» non compare per «Periodica»', async () => {
    const { wrapper, repo } = await mountApp(empty)
    await openNew(wrapper)
    await toggleOf(wrapper, 'Periodica').trigger('click')
    await vi.waitFor(() => expect(env.notificationsAllowed).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 30))
    expect(wrapper.find('.dialog').exists()).toBe(false)
    expect(await repo.getSetting('dndPromptShown', false)).toBe(false)
  })
})

test('Più avanti ordina e colora per la scadenza che si legge; il pallino del menù ignora le periodiche', async () => {
  const { wrapper, repo } = await mountApp(async db => {
    await putTask(db, 'Fra due mesi', { location: 'later', due: '2027-02-09' })
    await putTask(db, 'Quotidiana', { location: 'later', due: '2026-12-01', repeat: { ...DAILY, day: 1 } })
    await putTask(db, 'Ieri', { location: 'later', due: '2026-12-08' })
  })
  await openFromMenu(wrapper, 'Più avanti')
  await vi.waitFor(() => expect(later(wrapper).findAll('.headline').map(h => h.text())).toEqual(['Ieri', 'Quotidiana', 'Fra due mesi']))
  expect(metas(rowIn(later(wrapper), 'Quotidiana'))).toEqual(['Ogni giorno', 'Scade oggi'])
  const dot = () => wrapper.find('section[aria-label="Giornata"] .topbar .badge-dot').exists()
  await vi.waitFor(() => expect(dot()).toBe(true))
  await repo.updateTask((await repo.laterTasks()).find(t => t.title === 'Ieri')!.id, { due: '2027-03-01' })
  await vi.waitFor(() => expect(dot()).toBe(false))
})

test('con più periodiche: «In giornata» e la ripetizione si aggiornano subito per ognuna', async () => {
  const { wrapper, repo } = await mountApp(empty)
  const titles = ['Uno', 'Due', 'Tre']
  for (const title of titles) await add(repo, { title, due: '2026-12-20', repeat: DAILY })
  await openFromMenu(wrapper, 'Più avanti')
  await vi.waitFor(() => expect(rowIn(later(wrapper), 'Tre')).toBeDefined())
  for (const title of titles) {
    await rowIn(later(wrapper), title).get('.btn.tonal').trigger('click')
    await vi.waitFor(() => expect(rowIn(later(wrapper), title).text()).toContain('In giornata'))
    await new Promise(r => setTimeout(r, 450))
  }
  for (const t of await repo.laterTasks()) {
    await repo.updateTask(t.id, { repeat: WEEKLY })
    await vi.waitFor(() => expect(metas(rowIn(inDay(wrapper), t.title))).toContain('Ogni settimana'))
  }
})

test('le Impostazioni dicono quando arrivano gli avvisi', async () => {
  const { wrapper } = await mountApp(empty)
  await openFromMenu(wrapper, 'Impostazioni')
  expect(screen(wrapper, 'Impostazioni').text()).toContain('Il giorno prima per le importanti, il giorno stesso per le periodiche')
})

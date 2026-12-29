/**
 * Le periodiche quando si unisce un backup (core/restorePeriodics.ts; spec task periodici §8): vince il lato andato più avanti, una volta
 * fatta resta fatta, la ripetizione si sceglie intera, e dopo l'unione non restano due volte in corso né task che non si vedono.
 */
import type { Entry, Repeat, Task } from '../../src/core/model'
import { compare, merge, type Tables, type Take } from '../../src/core/restore'

// mercoledì 6 gennaio 2027, ore 10
const NOW = +new Date(2027, 0, 6, 10)
const TAKES: Take[] = ['app', 'backup']
const base = { createdAt: 1, updatedAt: 1, deletedAt: null }
const MONTHLY: Repeat = { every: 1, unit: 'month', from: 'due', day: 5 }
const WEEKLY: Repeat = { every: 1, unit: 'week', from: 'due', day: 5 }
const task = (over: Partial<Task> = {}): Task => ({ ...base, id: 't', title: 'Palestra', categoryId: null, due: null, location: 'day', important: false, remindedDue: null, remindedAt: null, repeat: null, periodicId: null, lastDone: null, ...over })
/** La periodica 'p', con la volta da fare che scade il 5 gennaio. */
const P = (over: Partial<Task> = {}): Task => task({ id: 'p', location: 'later', due: '2027-01-05', repeat: MONTHLY, ...over })
/** Una volta di 'p'. */
const V = (over: Partial<Task> = {}): Task => task({ id: 'v', due: '2027-01-05', periodicId: 'p', ...over })
/** Una voce; l'id viene dalla task e dal giorno, come se le due copie avessero la stessa. */
const E = (taskId: string, day: number, over: Partial<Entry> = {}): Entry => {
  const date = `2027-01-0${day}`
  return { ...base, id: `${taskId}-${day}`, taskId, date, position: 0, done: false, doneAt: null, since: date, ...over }
}
const done = { done: true, doneAt: 9 }
const tables = (tasks: Task[], entries: Entry[] = []): Tables => ({ categories: [], tasks, entries, notes: [], documents: [] })
const row = (out: Tables, id: string) => out.tasks.find(t => t.id === id)
/** Le voci vive di una task: 'giorno☑' o 'giorno☐'. */
const days = (out: Tables, id: string) => out.entries.filter(e => e.taskId === id && e.deletedAt === null).map(e => `${Number(e.date.slice(8))}${e.done ? '☑' : '☐'}`).sort()

describe('stessa ripetizione', () => {
  // da una parte ancora da fare, dall'altra fatta il 6
  const behind = tables([P(), V()], [E('v', 5), E('v', 6)])
  const ahead = tables([P({ due: '2027-02-05', lastDone: '2027-01-06' }), V()], [E('v', 5), E('v', 6, done)])

  test.each(TAKES)('backup più avanti: scadenza, ultima volta e spunta vengono da lì (%s)', take => {
    const out = merge(behind, ahead, take, NOW)
    expect(row(out, 'p')).toMatchObject({ due: '2027-02-05', lastDone: '2027-01-06', location: 'later' })
    expect(days(out, 'v')).toEqual(['5☐', '6☑'])
    expect(compare(behind, ahead, NOW).differ).toEqual([])
  })

  test.each(TAKES)('backup più indietro: niente torna da fare (%s)', take => {
    expect(merge(ahead, behind, take, NOW)).toEqual(ahead)
    expect(compare(ahead, behind, NOW).differ).toEqual([])
  })

  test.each(TAKES)('fatta nel backup ieri, e riportata a oggi nell\'app: la copia di oggi se ne va (%s)', take => {
    const backup = tables([P({ due: '2027-02-05', lastDone: '2027-01-05' }), V()], [E('v', 5, done)])
    expect(days(merge(behind, backup, take, NOW), 'v')).toEqual(['5☑'])
    // e al contrario la copia del backup non entra
    expect(days(merge(backup, behind, take, NOW), 'v')).toEqual(['5☑'])
  })

  test.each(TAKES)('stesso giorno ma voci con id diversi: fatta resta fatta (%s)', take => {
    const backup = tables(ahead.tasks, [E('v', 6, { ...done, id: 'altra' })])
    expect(days(merge(behind, backup, take, NOW), 'v')).toEqual(['5☐', '6☑'])
  })

  test('il titolo diverso si nomina una volta sola, e si sceglie', () => {
    const backup = tables([P({ title: 'Corsa' }), V({ title: 'Corsa' })], [E('v', 5), E('v', 6)])
    expect(compare(behind, backup, NOW)).toEqual({ missing: { notes: 0, tasks: 0, documents: 0 }, differ: ['Palestra'] })
    expect(merge(behind, backup, 'app', NOW)).toEqual(behind)
    expect(merge(behind, backup, 'backup', NOW).tasks.map(t => t.title)).toEqual(['Corsa', 'Corsa'])
  })

  test.each(TAKES)('saltata nel backup: la volta aperta nell\'app lascia la giornata (%s)', take => {
    const backup = tables([P({ due: '2027-02-05' }), V({ location: 'past' })], [E('v', 5)])
    const out = merge(behind, backup, take, NOW)
    expect(row(out, 'v')?.location).toBe('past')
    expect(days(out, 'v')).toEqual(['5☐'])
  })

  test.each(TAKES)('data spostata in avanti nel backup: la volta in corso la segue (%s)', take => {
    const backup = tables([P({ due: '2027-01-06' }), V({ due: '2027-01-06' })], [E('v', 5), E('v', 6)])
    const out = merge(behind, backup, take, NOW)
    expect([row(out, 'p')?.due, row(out, 'v')?.due, row(out, 'v')?.location]).toEqual(['2027-01-06', '2027-01-06', 'day'])
    expect(days(out, 'v')).toEqual(['5☐', '6☐'])
  })
})

describe('ripetizione diversa', () => {
  const app = tables([P({ due: '2027-02-05', lastDone: '2027-01-06' }), V()], [E('v', 6, done)])
  const backup = tables([P({ repeat: WEEKLY }), V()], [E('v', 6)])

  test('con «app» non cambia niente; con «backup» arrivano ripetizione, scadenza e ultima volta', () => {
    expect(compare(app, backup, NOW).differ).toEqual(['Palestra'])
    expect(merge(app, backup, 'app', NOW)).toEqual(app)
    const out = merge(app, backup, 'backup', NOW)
    expect(row(out, 'p')).toMatchObject({ repeat: WEEKLY, due: '2027-01-05', lastDone: null })
    expect(days(out, 'v')).toEqual(['6☐'])
  })
})

describe('«Periodica» accesa o spenta da una parte sola', () => {
  // la stessa task: normale in Giornata, e volta di una periodica nata dopo
  const plain = tables([task({ id: 'v' })], [E('v', 5), E('v', 6)])
  const on = tables([P(), V()], [E('v', 5), E('v', 6)])

  test.each(TAKES)('accesa nel backup su una task in Giornata: una sola in corso (%s)', take => {
    const out = merge(plain, on, take, NOW)
    expect(out.tasks.map(t => [t.id, t.location, t.periodicId, t.due])).toEqual([['v', 'day', 'p', '2027-01-05'], ['p', 'later', null, '2027-01-05']])
    expect(days(out, 'v')).toEqual(['5☐', '6☐'])
  })

  test.each(TAKES)('accesa solo nell\'app: resta com\'è (%s)', take => {
    expect(merge(on, plain, take, NOW)).toEqual(on)
  })

  test.each(TAKES)('accesa solo nell\'app, e poi fatta: la spunta resta (%s)', take => {
    const app = tables([P({ due: '2027-02-05', lastDone: '2027-01-06' }), V({ location: 'past' })], [E('v', 5), E('v', 6, done)])
    expect(merge(app, plain, take, NOW)).toEqual(app)
  })

  test.each(TAKES)('fatta e poi eliminata nell\'app: il giorno resta fatto e niente torna da fare (%s)', take => {
    const app = tables([P({ due: '2027-02-05', lastDone: '2027-01-06', deletedAt: 5 }), V({ location: 'past' })], [E('v', 5), E('v', 6, done)])
    const out = merge(app, on, take, NOW)
    expect(days(out, 'v')).toEqual(['5☐', '6☑'])
    expect(row(out, 'v')?.location).toBe('past')
  })

  // spenta: resta la riga della periodica, con le voci della volta
  const off = tables([P({ location: 'day', repeat: null })], [E('v', 5, { taskId: 'p' }), E('v', 6, { taskId: 'p' })])

  test('spenta nell\'app: con «app» non cambia niente, con «backup» torna periodica e le voci passano alla volta', () => {
    expect(compare(off, on, NOW)).toEqual({ missing: { notes: 0, tasks: 0, documents: 0 }, differ: ['Palestra'] })
    expect(merge(off, on, 'app', NOW)).toEqual(off)
    const out = merge(off, on, 'backup', NOW)
    expect(row(out, 'p')).toMatchObject({ location: 'later', repeat: MONTHLY })
    expect(row(out, 'v')).toMatchObject({ location: 'day', periodicId: 'p' })
    expect([days(out, 'p'), days(out, 'v')]).toEqual([[], ['5☐', '6☐']])
  })

  test('spenta nel backup: con «app» non cambia niente, con «backup» la volta torna una task sola in Giornata', () => {
    expect(merge(on, off, 'app', NOW)).toEqual(on)
    const out = merge(on, off, 'backup', NOW)
    expect(out.tasks.map(t => [t.id, t.location, t.repeat])).toEqual([['p', 'day', null]])
    expect(days(out, 'p')).toEqual(['5☐', '6☐'])
  })

  test('spenta nel backup dopo averla fatta nell\'app: non resta una task della Giornata senza giorni', () => {
    const app = tables([P({ due: '2027-02-05', lastDone: '2027-01-06' }), V()], [E('v', 5), E('v', 6, done)])
    const backup = tables([P({ location: 'day', repeat: null })], [E('v', 5, { taskId: 'p' })])
    const out = merge(app, backup, 'backup', NOW)
    expect(row(out, 'p')).toMatchObject({ location: 'later', repeat: null })
    expect(days(out, 'v')).toEqual(['5☐', '6☑'])
  })

  test('periodica nel backup, task normale con giorni suoi nell\'app: le voci passano a una volta nuova', () => {
    const app = tables([P({ location: 'day', repeat: null })], [E('x', 6, { taskId: 'p' })])
    const out = merge(app, tables([P()]), 'backup', NOW)
    expect(days(out, 'p')).toEqual([])
    const turn = out.tasks.find(t => t.periodicId === 'p')!
    expect(turn).toMatchObject({ title: 'Palestra', location: 'day', due: '2027-01-05', repeat: null })
    expect(days(out, turn.id)).toEqual(['6☐'])
  })
})

describe('una volta che manca', () => {
  test('entra com\'è se manca anche la periodica', () => {
    const backup = tables([P(), V()], [E('v', 5), E('v', 6)])
    const app = tables([task({ id: 'altra' })])
    expect(merge(app, backup, 'app', NOW).tasks.slice(1)).toEqual(backup.tasks)
    // la periodica conta uno, le sue volte non contano
    expect(compare(app, backup, NOW).missing.tasks).toBe(1)
  })

  test.each([null, 5])('se la periodica c\'è (eliminata: %s) entra come storico, senza la voce di oggi', deletedAt => {
    const app = tables([P({ due: '2027-02-05', deletedAt })])
    const backup = tables([P(), V(), V({ id: 'w', due: '2026-12-05' })], [E('v', 5), E('v', 6), E('w', 4, done)])
    for (const take of TAKES) {
      const out = merge(app, backup, take, NOW)
      expect(row(out, 'v')?.location).toBe('past')
      expect(days(out, 'v')).toEqual(['5☐'])
      expect(days(out, 'w')).toEqual(['4☑'])
      expect(row(out, 'p')?.due).toBe('2027-02-05')
    }
    expect(compare(app, backup, NOW).missing.tasks).toBe(0)
  })

  test('se non le resta nessun giorno non entra', () => {
    const app = tables([P({ due: '2027-02-05' })])
    expect(merge(app, tables([P(), V()], [E('v', 6)]), 'app', NOW)).toEqual(app)
  })
})

test('unire due volte non cambia più niente', () => {
  const app = tables([P(), V()], [E('v', 5), E('v', 6)])
  const backups = [
    tables([P({ due: '2027-02-05', lastDone: '2027-01-05' }), V()], [E('v', 5, done)]),
    tables([P({ repeat: WEEKLY, due: '2027-01-12' }), V({ location: 'past' }), V({ id: 'w', due: '2027-01-12' })], [E('v', 5), E('w', 6)]),
    tables([P({ location: 'day', repeat: null })], [E('v', 5, { taskId: 'p' })]),
  ]
  for (const backup of backups) for (const take of TAKES) {
    const once = merge(app, backup, take, NOW)
    expect(merge(once, backup, take, NOW + 1)).toEqual(once)
  }
})

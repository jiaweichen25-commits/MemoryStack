/**
 * Le date delle task periodiche (src/core/repeat.ts; spec task periodici §7.4, §9): la data dopo, la scadenza da mostrare,
 * le prossime per gli avvisi, il giorno del mese che si tiene, e come si legge la ripetizione.
 */
import type { Repeat } from '../../src/core/model'
import { currentDue, nextDue, repeatLabel, sameRepeat, step, upcomingDues, withDay } from '../../src/core/repeat'

/** Una ripetizione; il giorno del mese voluto è quello della scadenza `due`. */
const every = (n: number, unit: Repeat['unit'], from: Repeat['from'], due: string): Repeat => ({ every: n, unit, from, day: Number(due.slice(8)) })

test.each([
  ['2027-01-05', 'month', '2027-01-08', '2027-02-05', '2027-02-08'],
  ['2027-01-05', 'month', '2027-01-03', '2027-02-05', '2027-02-03'],
  ['2027-01-05', 'week', '2027-01-14', '2027-01-19', '2027-01-21'],
  ['2027-01-31', 'month', '2027-01-31', '2027-02-28', '2027-02-28'],
  ['2028-02-29', 'year', '2028-02-29', '2029-02-28', '2029-02-28'],
] as const)('scadenza %s, ogni %s, fatta il %s: dalla scadenza %s, dal completamento %s', (due, unit, on, fromDue, fromDone) => {
  expect(nextDue(due, every(1, unit, 'due', due), on)).toBe(fromDue)
  expect(nextDue(due, every(1, unit, 'done', due), on)).toBe(fromDone)
})

test('il fine mese non scivola: la mensile del 31 torna al 31 marzo, la 29 febbraio al 29 nel 2032', () => {
  const monthly = every(1, 'month', 'due', '2027-01-31')
  expect(nextDue('2027-02-28', monthly, '2027-02-28')).toBe('2027-03-31')
  expect(nextDue('2027-03-31', monthly, '2027-03-31')).toBe('2027-04-30')
  const yearly = every(1, 'year', 'due', '2028-02-29')
  expect(nextDue('2031-02-28', yearly, '2031-02-28')).toBe('2032-02-29')
})

test('dal completamento conta il giorno in cui è fatta, non quello voluto prima', () => {
  // era del 31; fatta il 10 febbraio, torna il 10 marzo
  expect(nextDue('2027-01-31', every(1, 'month', 'done', '2027-01-31'), '2027-02-10')).toBe('2027-03-10')
})

test('ogni N, a cavallo dell\'anno e dell\'ora legale', () => {
  expect(step('2026-12-31', every(2, 'month', 'due', '2026-12-31'), 1)).toBe('2027-02-28')
  expect(step('2026-12-31', every(2, 'month', 'due', '2026-12-31'), 2)).toBe('2027-04-30')
  expect(step('2027-01-05', every(3, 'week', 'due', '2027-01-05'), 1)).toBe('2027-01-26')
  expect(step('2027-03-27', every(1, 'day', 'due', '2027-03-27'), 2)).toBe('2027-03-29')
  expect(step('2027-10-26', every(1, 'week', 'due', '2027-10-26'), 1)).toBe('2027-11-02')
})

test('la scadenza da mostrare è l\'ultima arrivata', () => {
  const weekly = every(1, 'week', 'due', '2027-01-05')
  expect(currentDue({ due: '2027-01-05', repeat: weekly }, '2027-01-11')).toBe('2027-01-05')
  expect(currentDue({ due: '2027-01-05', repeat: weekly }, '2027-01-12')).toBe('2027-01-12')
  expect(currentDue({ due: '2027-01-05', repeat: weekly }, '2027-01-14')).toBe('2027-01-12')
  // futura: resta lei
  expect(currentDue({ due: '2027-01-05', repeat: weekly }, '2027-01-01')).toBe('2027-01-05')
  // contando dal completamento la data dopo non esiste finché non la fai
  expect(currentDue({ due: '2027-01-05', repeat: { ...weekly, from: 'done' } }, '2027-02-01')).toBe('2027-01-05')
  // non periodica
  expect(currentDue({ due: '2027-01-05', repeat: null }, '2027-02-01')).toBe('2027-01-05')
  expect(currentDue({ due: null, repeat: null }, '2027-02-01')).toBeNull()
})

test('le prossime scadenze, da un giorno compreso', () => {
  const daily = every(1, 'day', 'due', '2027-01-05')
  const two = upcomingDues('2027-01-05', daily, '2027-04-10', 14)
  expect(two).toHaveLength(14)
  expect([two[0], two[13]]).toEqual(['2027-04-10', '2027-04-23'])
  expect(upcomingDues('2027-02-10', every(1, 'month', 'due', '2027-02-10'), '2027-01-05', 2)).toEqual(['2027-02-10', '2027-03-10'])
  // dal completamento ce n'è una sola, e nessuna se è già passata
  expect(upcomingDues('2027-02-10', every(1, 'month', 'done', '2027-02-10'), '2027-01-05', 14)).toEqual(['2027-02-10'])
  expect(upcomingDues('2027-01-01', every(1, 'month', 'done', '2027-01-01'), '2027-01-05', 14)).toEqual([])
})

test('il giorno del mese che si tiene cambiando la periodica', () => {
  const choice = { every: 1, unit: 'month', from: 'due' } as const
  const before = { repeat: every(1, 'month', 'due', '2027-01-31'), due: '2027-02-28' }
  // la data che si leggeva era il fine mese di una del 31: resta 31
  expect(withDay(choice, '2027-02-28', before)).toEqual({ ...choice, day: 31 })
  // una data scelta adesso vale per com'è
  expect(withDay(choice, '2027-02-27', before).day).toBe(27)
  expect(withDay(choice, '2027-02-28', null).day).toBe(28)
  // una settimanale non ha un giorno del mese da tenere
  expect(withDay(choice, '2027-02-28', { repeat: every(1, 'week', 'due', '2027-01-31'), due: '2027-02-28' }).day).toBe(28)
  // non è fine mese: il giorno voluto non c'entra più
  expect(withDay(choice, '2027-02-10', { ...before, due: '2027-02-10' }).day).toBe(10)
})

test('come si legge, e quando due ripetizioni sono uguali', () => {
  const label = (n: number, unit: Repeat['unit']) => repeatLabel({ every: n, unit, from: 'due' })
  expect([label(1, 'day'), label(1, 'week'), label(1, 'month'), label(1, 'year')]).toEqual(['Ogni giorno', 'Ogni settimana', 'Ogni mese', 'Ogni anno'])
  expect([label(2, 'day'), label(2, 'week'), label(3, 'month'), label(5, 'year')]).toEqual(['Ogni 2 giorni', 'Ogni 2 settimane', 'Ogni 3 mesi', 'Ogni 5 anni'])
  expect(sameRepeat(every(1, 'month', 'due', '2027-01-05'), every(1, 'month', 'due', '2027-01-31'))).toBe(true)
  expect(sameRepeat(every(1, 'month', 'due', '2027-01-05'), every(1, 'month', 'done', '2027-01-05'))).toBe(false)
  expect(sameRepeat(every(1, 'month', 'due', '2027-01-05'), every(2, 'month', 'due', '2027-01-05'))).toBe(false)
})

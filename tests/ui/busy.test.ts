/**
 * Un lavoro alla volta (ui/busy.ts): import di file, import dei dati, backup e ripristino si escludono, e chi non parte dice perché.
 */
import { useBusy } from '../../src/ui/busy'

test('claim occupa, il secondo riceve null, e liberare due volte non toglie il lavoro di un altro', () => {
  const { work, claim } = useBusy()
  const free = claim('import')
  expect(work.value).toBe('import')
  expect(claim('backup')).toBeNull()
  free!()
  expect(work.value).toBeNull()
  const freeBackup = claim('backup')
  free!()
  expect(work.value).toBe('backup')
  freeBackup!()
  expect(work.value).toBeNull()
})

test.each([
  ['import', "Un'importazione è già in corso."],
  ['json', "C'è un'importazione di dati in corso."],
  ['backup', "C'è un backup in corso."],
  ['restore', "C'è un ripristino in corso."],
] as const)('con %s in corso si legge il motivo', (kind, text) => {
  const busy = useBusy()
  const free = busy.claim(kind)
  expect(busy.text()).toBe(text)
  free!()
})

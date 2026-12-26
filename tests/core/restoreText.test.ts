/** Le frasi del ripristino (core/restoreText.ts): singolari, plurali ed elenchi. */
import { differTitle, joined, missingText, restoredText, namesText } from '../../src/core/restoreText'

const none = { files: 0, bytes: 0, notes: 0, tasks: 0 }

test('cosa manca, ad app vuota e con dati', () => {
  expect(missingText({ files: 9, bytes: 1.9e9, notes: 12, tasks: 4 }, true)).toBe("Torna tutto com'era: 9 file (1,9 GB), 12 note e 4 task.")
  expect(missingText({ ...none, notes: 1 }, false)).toBe("All'app manca 1 nota. Quello che c'è già resta.")
  expect(missingText({ ...none, notes: 2 }, false)).toBe("All'app mancano 2 note. Quello che c'è già resta.")
  expect(missingText({ ...none, files: 1, bytes: 5, tasks: 1 }, false)).toBe("All'app mancano 1 file (1 MB) e 1 task. Quello che c'è già resta.")
  expect(missingText(none, false)).toBe("All'app non manca niente.")
})

test('i diversi: quanti, e i nomi', () => {
  expect(differTitle(1)).toBe('1 elemento è diverso da quello del backup')
  expect(differTitle(3)).toBe('3 elementi sono diversi da quelli del backup')
  expect(namesText(['a'])).toBe('«a»')
  expect(namesText(['a', 'b', 'c'])).toBe('«a», «b» e «c»')
  expect(namesText(['a', 'b', 'c', 'd'])).toBe('«a», «b», «c» e un altro')
  expect(namesText(['a', 'b', 'c', 'd', 'e'])).toBe('«a», «b», «c» e altri 2')
  expect(joined(['x', 'y', 'z'])).toBe('x, y e z')
})

test('com\'è andata', () => {
  const some = { notes: 2, tasks: 1 }
  expect(restoredText({ files: 210, ...some }, ['Lezione 3', 'b', 'c', 'd'], true)).toBe('Ripristinati 210 file. 4 non ci sono o sono rovinati: «Lezione 3» e altri 3.')
  expect(restoredText({ files: 1, ...some }, ['b'], true)).toBe("Ripristinato 1 file. 1 non c'è o è rovinato: «b».")
  expect(restoredText({ files: 3, ...some }, [], false)).toBe('Ripristinati 3 file, senza i riservati.')
  expect(restoredText({ files: 0, ...some }, [], true)).toBe('Ripristinate 2 note e 1 task.')
  expect(restoredText({ files: 0, notes: 1, tasks: 0 }, [], true)).toBe('Ripristinata 1 nota.')
  expect(restoredText({ files: 0, notes: 0, tasks: 0 }, [], true)).toBe('Ripristino finito.')
})

/**
 * Unire un backup ai dati dell'app (core/restore.ts): entra ciò che manca, ciò che è diverso si nomina e si sceglie, e niente dell'app sparisce.
 */
import type { Category, Entry, Note, Task } from '../../src/core/model'
import { compare, isEmpty, merge, type Tables } from '../../src/core/restore'
import { audioRow, docRow } from '../db/helpers'

const NOW = 1000
const base = { createdAt: 1, updatedAt: 1, deletedAt: null }
const cat = (over: Partial<Category> = {}): Category => ({ ...base, id: 'c1', kind: 'task', name: 'Studio', colorIndex: 1, shape: 'star', order: 0, ...over })
const task = (over: Partial<Task> = {}): Task => ({ ...base, id: 't1', title: 'Tesina', categoryId: null, due: null, location: 'day', important: false, remindedDue: null, remindedAt: null, repeat: null, periodicId: null, lastDone: null, ...over })
const entry = (over: Partial<Entry> = {}): Entry => ({ ...base, id: 'e1', taskId: 't1', date: '2026-12-01', position: 0, done: false, doneAt: null, since: '2026-12-01', ...over })
const note = (over: Partial<Note> = {}): Note => ({ ...base, id: 'n1', title: 'Spesa', text: 'latte', categoryId: null, reserved: false, ...over })
const tables = (over: Partial<Tables> = {}): Tables => ({ categories: [], tasks: [], entries: [], notes: [], documents: [], ...over })

test('app vuota: niente task, note o schede, nemmeno nel Cestino; le categorie non contano', () => {
  expect(isEmpty(tables({ categories: [cat()] }))).toBe(true)
  expect(isEmpty(tables({ notes: [note({ deletedAt: 5 })] }))).toBe(false)
  expect(isEmpty(tables({ tasks: [task()] }))).toBe(false)
  expect(isEmpty(tables({ documents: [docRow()] }))).toBe(false)
})

describe('app vuota', () => {
  test('torna tutto com\'era, e la categoria di partenza omonima lascia il posto a quella del backup', () => {
    const backup = tables({ categories: [cat({ id: 'vecchia', colorIndex: 7, order: 1 })], tasks: [task({ categoryId: 'vecchia' })], entries: [entry()], notes: [note()], documents: [docRow({ id: 'd' })] })
    const app = tables({ categories: [cat(), cat({ id: 'mia', name: 'Mia', order: 1 })] })
    const out = merge(app, backup, 'app', NOW)
    expect(out.tasks).toEqual(backup.tasks)
    expect(out.entries).toEqual(backup.entries)
    expect(out.notes).toEqual(backup.notes)
    expect(out.documents).toEqual(backup.documents)
    // Quella creata a mano resta, dopo quelle del backup.
    expect(out.categories).toEqual([backup.categories[0], expect.objectContaining({ id: 'mia', order: 2 })])
  })
})

describe('app con dati', () => {
  const app = tables({ notes: [note()] })

  test('entra solo ciò che manca', () => {
    const backup = tables({ notes: [note({ text: 'pane' }), note({ id: 'n2', title: 'Altra' })], documents: [docRow({ id: 'd' })], tasks: [task()], entries: [entry()] })
    expect(compare(app, backup)).toEqual({ missing: { notes: 1, tasks: 1, documents: 1 }, differ: ['Spesa'] })
    const out = merge(app, backup, 'app', NOW)
    expect(out.notes).toEqual([app.notes[0], backup.notes[1]])
    expect(out.documents).toEqual(backup.documents)
    expect(out.tasks).toEqual(backup.tasks)
  })

  test('con «Metti quelli del backup» cambia ciò che si legge, non dove si era arrivati', () => {
    const mine = audioRow({ id: 'a', name: 'Podcast', lastPositionMs: 9000, speed: 2, createdAt: 50 })
    const theirs = audioRow({ id: 'a', name: 'Vecchio nome', lastPositionMs: 100, speed: 1, createdAt: 49, updatedAt: 3 })
    const out = merge(tables({ documents: [mine], notes: [note()] }), tables({ documents: [theirs], notes: [note({ text: 'pane', title: 'Lista' })] }), 'backup', NOW)
    expect(out.documents).toEqual([{ ...mine, name: 'Vecchio nome', updatedAt: NOW }])
    expect(out.notes[0]).toEqual({ ...note(), title: 'Lista', text: 'pane', updatedAt: NOW })
  })

  test('pagina, punto, avvisi e date diversi non sono una differenza', () => {
    const mine = tables({ documents: [docRow({ id: 'd', lastPage: 9, updatedAt: 9 })], tasks: [task({ remindedAt: 7, remindedDue: '2026-12-01' })] })
    const theirs = tables({ documents: [docRow({ id: 'd', lastPage: 2 })], tasks: [task()] })
    expect(compare(mine, theirs).differ).toEqual([])
    expect(merge(mine, theirs, 'backup', NOW)).toEqual(mine)
  })

  test('ogni cosa diversa si nomina una volta sola, e una nota senza titolo con le sue prime parole', () => {
    const mine = tables({
      categories: [cat()], tasks: [task({ title: 'Tesina nuova' })], entries: [entry()],
      notes: [note({ id: 'a', title: '', text: 'comprare il pane e poi anche il latte in quel negozio' }), note({ id: 'b', title: '', text: 'x', reserved: true })],
    })
    const theirs = tables({
      categories: [cat({ colorIndex: 9 })], tasks: [task()], entries: [entry({ done: true, doneAt: 5 })],
      notes: [note({ id: 'a', title: '', text: 'altro' }), note({ id: 'b', title: '', text: 'y', reserved: true })],
    })
    expect(compare(mine, theirs).differ).toEqual(['Studio', 'Tesina nuova', 'comprare il pane e poi anche il latte in…', 'Nota riservata'])
    const out = merge(mine, theirs, 'backup', NOW)
    expect(out.entries[0]).toMatchObject({ done: true, doneAt: 5 })
    expect(out.categories[0].colorIndex).toBe(9)
  })

  test('vivo nell\'app e nel Cestino del backup: resta vivo in tutti e due i casi', () => {
    const backup = tables({ notes: [note({ deletedAt: 5 })] })
    expect(compare(app, backup)).toEqual({ missing: { notes: 0, tasks: 0, documents: 0 }, differ: [] })
    for (const take of ['app', 'backup'] as const) expect(merge(app, backup, take, NOW).notes).toEqual(app.notes)
  })

  test('nel Cestino dell\'app resta lì, anche se nel backup è vivo o diverso', () => {
    const mine = tables({ notes: [note({ deletedAt: 5 })] })
    const backup = tables({ notes: [note({ text: 'altro' })] })
    expect(compare(mine, backup).differ).toEqual([])
    expect(merge(mine, backup, 'backup', NOW).notes).toEqual(mine.notes)
  })

  test('ciò che è riservato nell\'app lo resta, e da solo non è una differenza', () => {
    const mine = tables({ notes: [note({ reserved: true })], documents: [docRow({ id: 'd', reserved: true })] })
    const backup = tables({ notes: [note({ text: 'altro' })], documents: [docRow({ id: 'd' })] })
    expect(compare(mine, backup).differ).toEqual(['Spesa'])
    const out = merge(mine, backup, 'backup', NOW)
    expect(out.notes[0]).toMatchObject({ reserved: true, text: 'altro' })
    expect(out.documents).toEqual(mine.documents)
    // Al contrario, ciò che nel backup era riservato può tornarlo.
    expect(compare(backup, mine).differ).toContain('Reti')
    expect(merge(backup, mine, 'backup', NOW).documents[0].reserved).toBe(true)
  })
})

describe('il Cestino', () => {
  test('ciò che torna nel Cestino ha di nuovo 30 giorni, con le sue voci', () => {
    const backup = tables({
      tasks: [task({ deletedAt: 5 }), task({ id: 't2' })],
      entries: [
        entry({ deletedAt: 5 }),
        entry({ id: 'nascosta', date: '2026-12-02', deletedAt: 3 }),
        entry({ id: 'giornata', taskId: 't2', deletedAt: 4, trashedAsDay: true }),
      ],
      documents: [docRow({ id: 'd', deletedAt: 5 })],
    })
    const out = merge(tables({ notes: [note()] }), backup, 'app', NOW)
    expect(out.tasks[0].deletedAt).toBe(NOW)
    expect(out.documents[0].deletedAt).toBe(NOW)
    // La copia nascosta di un vecchio spostamento non torna: con la stessa data della task, si risveglierebbe con lei.
    expect(out.entries).toEqual([entry({ deletedAt: NOW }), entry({ id: 'giornata', taskId: 't2', deletedAt: NOW, trashedAsDay: true })])
  })

  test('le voci di una task che nell\'app è nel Cestino non tornano vive', () => {
    const mine = tables({ tasks: [task({ deletedAt: 5 })], entries: [] })
    const backup = tables({ tasks: [task()], entries: [entry()] })
    expect(merge(mine, backup, 'app', NOW).entries).toEqual([])
  })
})

describe('le categorie', () => {
  test('omonima e dello stesso tipo: non raddoppia, e chi la usava passa a quella dell\'app', () => {
    const mine = tables({ categories: [cat()], notes: [note()] })
    const backup = tables({ categories: [cat({ id: 'altra', name: 'studio ' }), cat({ id: 'c9', name: 'Studio', kind: 'pdf' })], tasks: [task({ categoryId: 'altra' })], documents: [docRow({ id: 'd', categoryId: 'c9' })] })
    const out = merge(mine, backup, 'app', NOW)
    expect(out.categories.map(c => c.id)).toEqual(['c1', 'c9'])
    expect(out.tasks[0].categoryId).toBe('c1')
    expect(out.documents[0].categoryId).toBe('c9')
  })

  test('le nuove vanno in fondo al loro elenco', () => {
    const mine = tables({ categories: [cat({ order: 4 }), cat({ id: 'p', kind: 'pdf', order: 0 })], notes: [note()] })
    const backup = tables({ categories: [cat({ id: 'y', name: 'Y', order: 1 }), cat({ id: 'x', name: 'X', order: 0 })] })
    expect(merge(mine, backup, 'app', NOW).categories.slice(2).map(c => [c.id, c.order])).toEqual([['x', 5], ['y', 6]])
  })

  test('eliminata nell\'app: chi torna resta senza categoria', () => {
    const mine = tables({ categories: [cat({ deletedAt: 5 })], notes: [note()] })
    const backup = tables({ categories: [cat()], tasks: [task({ categoryId: 'c1' })] })
    const out = merge(mine, backup, 'app', NOW)
    expect(out.categories).toEqual(mine.categories)
    expect(out.tasks[0].categoryId).toBeNull()
  })

  test('una categoria omonima con un altro id non rende diverso ciò che la usa', () => {
    const mine = tables({ categories: [cat()], tasks: [task({ categoryId: 'c1' })] })
    const backup = tables({ categories: [cat({ id: 'altra' })], tasks: [task({ categoryId: 'altra' })] })
    expect(compare(mine, backup).differ).toEqual([])
  })
})

describe('le voci dei giorni', () => {
  test('tornano dopo quelle che ci sono, e non se quel giorno la task c\'è già', () => {
    const mine = tables({ tasks: [task(), task({ id: 't2' })], entries: [entry({ id: 'altra-id' }), entry({ id: 'e2', taskId: 't2', position: 3 })] })
    const backup = tables({ tasks: [task(), task({ id: 't3' }), task({ id: 't4' })], entries: [entry(), entry({ id: 'e3', taskId: 't3', position: 1 }), entry({ id: 'e4', taskId: 't4', position: 0 })] })
    const out = merge(mine, backup, 'app', NOW)
    expect(out.entries.slice(2).map(e => [e.id, e.position])).toEqual([['e4', 4], ['e3', 5]])
  })

  test('una voce senza la sua task non torna', () => {
    expect(merge(tables({ notes: [note()] }), tables({ entries: [entry({ taskId: 'nessuna' })] }), 'app', NOW).entries).toEqual([])
  })
})

test('unire due volte non cambia più niente', () => {
  const mine = tables({ categories: [cat()], notes: [note()], tasks: [task({ id: 't0' })], entries: [entry({ id: 'e0', taskId: 't0' })] })
  const backup = tables({ categories: [cat({ id: 'altra' }), cat({ id: 'n', name: 'Nuova' })], notes: [note({ text: 'pane' }), note({ id: 'n2', deletedAt: 3 })], tasks: [task({ categoryId: 'altra' })], entries: [entry()], documents: [docRow({ id: 'd' })] })
  for (const take of ['app', 'backup'] as const) {
    const once = merge(mine, backup, take, NOW)
    expect(merge(once, backup, take, NOW + 1)).toEqual(once)
  }
})

/**
 * Il piano del backup nella cartella (core/folderPlan.ts): come si chiamano i file, cosa si copia, si rinomina e si toglie, quando si chiede
 * prima di togliere, e le scritte della schermata e del menù.
 */
import type { Document } from '../../src/core/model'
import {
  bigLoss, filePath, folderCounts, type FolderFile, type FolderJournal, folderLabel, interruptedText, missedText, pathKey, pendingText, planUpdate, sealedPath, settle, strangers,
} from '../../src/core/folderPlan'
import { audioRow, docRow, imageRow, videoRow } from '../db/helpers'

const at = (path: string, over: Partial<FolderFile> = {}): FolderFile => ({ path, size: 1024, modified: 5, sha256: 'x', ...over })
const journal = (over: Partial<FolderJournal> = {}): FolderJournal => ({
  folderId: 'f', writerId: 'w', lock: null, files: {}, copying: [], cleanup: [], sealedData: null, plainNotes: [], sealedNotes: [], missed: {}, interrupted: false, ...over,
})
const taken = (...paths: string[]) => new Set(paths.map(pathKey))
const plan = (docs: Document[], files: Record<string, FolderFile> = {}, keyId: string | null = null, extra: string[] = []) =>
  planUpdate(docs, files, [...Object.values(files), ...extra.map(p => at(p))], keyId)
const copies = (p: ReturnType<typeof plan>) => p.copy.map(c => c.path)

describe('i nomi', () => {
  test.each([
    ['Dispensa reti', 'Leggere/Dispensa reti.pdf'],
    ['Analisi: 1/2?', 'Leggere/Analisi_ 1_2_.pdf'],
    ['a\\b*"<>|\n', 'Leggere/a_b______.pdf'],
    ['..', 'Leggere/_.pdf'],
    ['.nascosto', 'Leggere/_nascosto.pdf'],
    ['Reti. ', 'Leggere/Reti.pdf'],
    ['', 'Leggere/File.pdf'],
    ['   ', 'Leggere/File.pdf'],
  ])('«%s»', (name, path) => {
    expect(filePath(docRow({ name }), new Set())).toBe(path)
  })

  test('ogni sezione ha la sua cartella, e l\'estensione è quella del file', () => {
    expect(filePath(imageRow({ name: 'Lavagna', fileName: 'x.jpg' }), new Set())).toBe('Immagini/Lavagna.jpg')
    expect(filePath(audioRow({ name: 'Lezione', fileName: 'x.m4a' }), new Set())).toBe('Audio/Lezione.m4a')
    expect(filePath(videoRow({ name: 'Lab', fileName: 'x.mp4' }), new Set())).toBe('Video/Lab.mp4')
  })

  test('un nome lunghissimo resta sotto 200 byte più l\'estensione, senza tagliare un emoji a metà', () => {
    const path = filePath(docRow({ name: '😀'.repeat(80) }), new Set())
    expect(path).toBe(`Leggere/${'😀'.repeat(50)}.pdf`)
  })

  test('doppioni, maiuscole e accenti scritti in due modi prendono un numero', () => {
    expect(filePath(docRow({ name: 'Lezione' }), taken('Leggere/Lezione.pdf'))).toBe('Leggere/Lezione (2).pdf')
    expect(filePath(docRow({ name: 'LEZIONE' }), taken('Leggere/Lezione.pdf', 'Leggere/lezione (2).pdf'))).toBe('Leggere/LEZIONE (3).pdf')
    expect(filePath(docRow({ name: 'Perche\u0301' }), taken('Leggere/perch\u00e9.pdf'))).toBe('Leggere/Perch\u00e9 (2).pdf')
  })

  test('il nome di un file cifrato è a caso', () => {
    expect(sealedPath()).toMatch(/^Riservati\/[0-9a-f]{32}\.cifrato$/)
    expect(sealedPath()).not.toBe(sealedPath())
  })
})

describe('cosa c\'è davvero', () => {
  test('un file conta solo se è al suo posto e della grandezza giusta', () => {
    const files = { a: at('Leggere/a.pdf'), b: at('Leggere/b.pdf'), c: at('Leggere/c.pdf') }
    const { files: there, leftovers } = settle(journal({ files }), [at('Leggere/A.pdf', { modified: 9 }), at('Leggere/b.pdf', { size: 7 })])
    // Il percorso è quello che c'è nella cartella; la data resta quella di quando l'abbiamo scritto.
    expect(there).toEqual({ a: at('Leggere/A.pdf') })
    expect(leftovers).toEqual([])
  })

  test('una rinomina a metà: il file si trova con il nome nuovo o con quello di prima', () => {
    const files = { a: { ...at('Leggere/nuovo.pdf'), was: 'Leggere/vecchio.pdf' }, b: { ...at('Leggere/b2.pdf'), was: 'Leggere/b.pdf' } }
    expect(settle(journal({ files }), [at('Leggere/vecchio.pdf'), at('Leggere/b2.pdf')]).files).toEqual({ a: at('Leggere/vecchio.pdf'), b: at('Leggere/b2.pdf') })
  })

  test('una copia rimasta a metà, o finita e non confermata, si toglie; quella che doveva sostituire resta', () => {
    const now = (path: string, over: Partial<FolderFile> = {}) => at(path, { modified: 0, sha256: '', ...over })
    const copying = [now('Leggere/a.pdf'), now('Leggere/b.pdf'), now('Riservati/c.cifrato', { size: 0, keyId: 'k' }), now('Leggere/d.pdf')]
    // d: con quel nome c'è un file di un'altra grandezza, che non può essere la nostra copia
    const listed = [at('Leggere/a.pdf.parziale', { size: 3 }), at('Leggere/b.pdf'), at('Riservati/c.cifrato', { size: 88 }), at('Leggere/d.pdf', { size: 4 }), at('Leggere/c.pdf')]
    const { files, leftovers } = settle(journal({ files: { c: at('Leggere/c.pdf') }, copying }), listed)
    expect(files).toEqual({ c: at('Leggere/c.pdf') })
    expect(leftovers.map(f => f.path)).toEqual(['Leggere/a.pdf.parziale', 'Leggere/b.pdf', 'Riservati/c.cifrato'])
  })

  test('un file già confermato non è un avanzo, anche se il diario lo segna ancora tra quelli in corso', () => {
    const listed = [at('Leggere/a.pdf'), at('Leggere/a.pdf.parziale', { size: 3 })]
    const { files, leftovers } = settle(journal({ files: { a: at('Leggere/a.pdf') }, copying: [at('Leggere/a.pdf', { sha256: '' })] }), listed)
    expect(files).toEqual({ a: at('Leggere/a.pdf') })
    expect(leftovers.map(f => f.path)).toEqual(['Leggere/a.pdf.parziale'])
  })

  test('nominati dall\'indice e sconosciuti al diario: solo quelli che ci sono, della stessa grandezza', () => {
    const named = [at('Leggere/a.pdf'), at('Leggere/b.pdf', { sha256: 'altro' }), at('Leggere/c.pdf'), at('Leggere/d.pdf'), { ...at('Leggere/nuovo.pdf'), was: 'Leggere/vecchio.pdf' }]
    const known = [at('Leggere/A.pdf'), at('Leggere/b.pdf')]
    const listed = [at('Leggere/a.pdf'), at('Leggere/b.pdf'), at('Leggere/c.pdf'), at('Leggere/d.pdf', { size: 9 }), at('Leggere/vecchio.pdf')]
    expect(strangers(named, known, listed).map(f => f.path)).toEqual(['Leggere/b.pdf', 'Leggere/c.pdf', 'Leggere/vecchio.pdf'])
  })

  test('da togliere resta solo ciò che c\'è ancora: quel nome potrebbe essere già di un altro', () => {
    const { cleanup } = settle(journal({ cleanup: [at('Leggere/a.pdf'), at('Leggere/b.pdf'), at('Leggere/c.pdf')] }), [at('Leggere/a.pdf'), at('Leggere/b.pdf', { size: 9 })])
    expect(cleanup).toEqual([at('Leggere/a.pdf')])
  })
})

describe('il piano', () => {
  const doc = (over: Parameters<typeof docRow>[0] = {}) => docRow({ id: 'a', name: 'Reti', ...over })

  test('si copia solo quello che non c\'è', () => {
    expect(copies(plan([doc()]))).toEqual(['Leggere/Reti.pdf'])
    expect(plan([doc()], { a: at('Leggere/Reti.pdf') })).toEqual({ copy: [], rename: [], remove: [] })
  })

  test('il nome di un file che l\'app non conosce è occupato, e il file non si tocca', () => {
    const p = plan([doc()], {}, null, ['Leggere/reti.PDF'])
    expect(copies(p)).toEqual(['Leggere/Reti (2).pdf'])
    expect(p.remove).toEqual([])
  })

  test('due nuovi con lo stesso nome', () => {
    expect(copies(plan([doc(), doc({ id: 'b' })]))).toEqual(['Leggere/Reti.pdf', 'Leggere/Reti (2).pdf'])
  })

  test('rinominato nell\'app: si rinomina e basta', () => {
    expect(plan([doc({ name: 'Reti 2' })], { a: at('Leggere/Reti.pdf') })).toEqual({ copy: [], rename: [{ id: 'a', from: 'Leggere/Reti.pdf', to: 'Leggere/Reti 2.pdf' }], remove: [] })
  })

  test('solo le maiuscole cambiate, o un nome già con il numero: niente da fare', () => {
    expect(plan([doc({ name: 'RETI' })], { a: at('Leggere/Reti.pdf') }).rename).toEqual([])
    expect(plan([doc()], { a: at('Leggere/Reti (2).pdf') }).rename).toEqual([])
    expect(plan([doc({ name: 'Reti (2)' })], { a: at('Leggere/Reti (2).pdf') }).rename).toEqual([])
    // «Reti (bozza)» non è «Reti» con un numero
    expect(plan([doc()], { a: at('Leggere/Reti (bozza).pdf') }).rename).toHaveLength(1)
  })

  test('due che si scambiano il nome non si incrociano mai', () => {
    const p = plan([doc({ name: 'B' }), doc({ id: 'b', name: 'A' })], { a: at('Leggere/A.pdf'), b: at('Leggere/B.pdf') })
    expect(p.rename.map(r => r.to)).toEqual(['Leggere/B (2).pdf', 'Leggere/A (2).pdf'])
  })

  test('diventato riservato: entra cifrato e la copia in chiaro si toglie con lui', () => {
    const old = at('Leggere/Reti.pdf')
    const p = plan([doc({ reserved: true })], { a: old }, 'k')
    expect(p.copy).toEqual([{ doc: expect.objectContaining({ id: 'a' }), path: expect.stringMatching(/^Riservati\//), sealed: true, replaces: old }])
    expect(p.remove).toEqual([])
  })

  test('non più riservato: entra in chiaro e si toglie il cifrato', () => {
    const old = at('Riservati/x.cifrato', { keyId: 'k', size: 1100 })
    expect(plan([doc()], { a: old }, 'k').copy).toEqual([{ doc: expect.anything(), path: 'Leggere/Reti.pdf', sealed: false, replaces: old }])
  })

  test('un cifrato con la chiave giusta resta, anche rinominato nell\'app; con un\'altra si rifà', () => {
    const old = at('Riservati/x.cifrato', { keyId: 'k', size: 1100 })
    expect(plan([doc({ reserved: true, name: 'Altro' })], { a: old }, 'k')).toEqual({ copy: [], rename: [], remove: [] })
    expect(plan([doc({ reserved: true })], { a: old }, 'nuova').copy[0].replaces).toEqual(old)
  })

  test('nel Cestino resta nella cartella; senza scheda si toglie', () => {
    const files = { a: at('Leggere/Reti.pdf'), z: at('Leggere/Vecchio.pdf') }
    expect(plan([doc({ deletedAt: 9 })], files)).toEqual({ copy: [], rename: [], remove: [files.z] })
  })
})

describe('i conti e le scritte', () => {
  const now = new Date(2026, 11, 9, 10)

  test('nuovi, da proteggere, e quanto pesano i nuovi', () => {
    const docs = [
      docRow({ id: 'nuovo', size: 10 }), docRow({ id: 'copiato' }), docRow({ id: 'svelato', reserved: true }), docRow({ id: 'protetto', reserved: true }),
      docRow({ id: 'nuovo-2', size: 5 }), docRow({ id: 'fallito', size: 7 }), docRow({ id: 'perso', size: 1000 }),
    ]
    const j = journal({
      files: { copiato: at('Leggere/c.pdf'), svelato: at('Leggere/s.pdf'), protetto: at('Riservati/p.cifrato', { keyId: 'k' }) },
      plainNotes: ['n1', 'n2'],
      missed: { fallito: 'failed', perso: 'gone' },
    })
    // «perso»: il file non c'è nemmeno nell'app, quindi non è un file nuovo da copiare
    expect(folderCounts(docs, ['n1', 'n3'], j)).toEqual({ fresh: 3, bytes: 22, toProtect: 2 })
  })

  test('la riga sotto la data', () => {
    expect(pendingText({ fresh: 0, bytes: 0, toProtect: 0 })).toBe('')
    expect(pendingText({ fresh: 1, bytes: 5, toProtect: 0 })).toBe('1 file nuovo')
    expect(pendingText({ fresh: 12, bytes: 5, toProtect: 1 })).toBe('12 file nuovi · 1 da proteggere')
  })

  test('la scritta del menù', () => {
    const three = +new Date(2026, 11, 6, 20)
    expect(folderLabel(null, { fresh: 9, bytes: 1, toProtect: 0 }, now)).toEqual({ text: 'Nessun backup ancora · 9 file nuovi', stale: true })
    expect(folderLabel(three, { fresh: 0, bytes: 0, toProtect: 0 }, now)).toEqual({ text: 'Ultimo backup: 3 giorni fa', stale: false })
    expect(folderLabel(+new Date(2026, 10, 24), { fresh: 2, bytes: 1, toProtect: 0 }, now)).toEqual({ text: 'Ultimo backup: 15 giorni fa · 2 file nuovi', stale: true })
  })

  test('quelli non entrati, per nome', () => {
    expect(missedText(['Lezione 3'])).toBe('1 file non è nel backup: «Lezione 3».')
    expect(missedText(['Lezione 3', 'B'])).toBe('2 file non sono nel backup: «Lezione 3» e un altro.')
    expect(missedText(['Lezione 3', 'B', 'C', 'D'])).toBe('4 file non sono nel backup: «Lezione 3» e altri 3.')
  })

  test('un backup interrotto', () => {
    expect(interruptedText(8, false)).toBe('Backup interrotto: mancano 8 file. Quello di prima è ancora buono.')
    expect(interruptedText(1, true)).toBe('Backup non finito: manca 1 file.')
    expect(interruptedText(0, false)).toBe('Backup interrotto. Quello di prima è ancora buono.')
    expect(interruptedText(0, true)).toBe('Backup non finito.')
  })

  test('si chiede prima di togliere molto', () => {
    const before = { notes: 60, tasks: 40 }
    expect(bigLoss({ files: 10, notes: 5, tasks: 5 }, before)).toBeNull()
    expect(bigLoss({ files: 11, notes: 0, tasks: 0 }, before)).toBe("Dalla cartella verranno tolti 11 file che non sono più nell'app.")
    expect(bigLoss({ files: 0, notes: 11, tasks: 0 }, before)).toBeNull()
    expect(bigLoss({ files: 0, notes: 10, tasks: 0 }, { notes: 10, tasks: 0 })).toBeNull()
    expect(bigLoss({ files: 0, notes: 11, tasks: 1 }, { notes: 30, tasks: 10 })).toBe("Dalla cartella verranno tolte 11 note e 1 task che non sono più nell'app.")
    expect(bigLoss({ files: 120, notes: 34, tasks: 2 }, before)).toBe("Dalla cartella verranno tolti 120 file, 34 note e 2 task che non sono più nell'app.")
    expect(bigLoss({ files: 1, notes: 1, tasks: 30 }, before)).toBe("Dalla cartella verranno tolti 1 file, 1 nota e 30 task che non sono più nell'app.")
  })
})

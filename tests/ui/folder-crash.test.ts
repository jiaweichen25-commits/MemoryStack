/**
 * «Aggiorna backup» interrotto in ogni punto (spec Backup §9): qualunque operazione si perda, prima, a metà o appena fatta, la cartella si può
 * ripristinare, l'aggiornamento dopo la lascia come se niente fosse, e di un contenuto riservato non resta nessuna copia in chiaro.
 */
import { joinIndex, readSealed } from '../../src/core/folderIndex'
import type { FolderJournal } from '../../src/core/folderPlan'
import type { Repo } from '../../src/db/repo'
import type { SessionDb } from '../../src/db/schema'
import { loadIndex, updateFolder } from '../../src/ui/folderUpdate'
import { freshRepo, putDocumentRow, putImageRow, putNoteRow } from '../db/helpers'
import { type FakeFolder, fakeFolder, unseal } from './fakeFolder'

const WHEN = ['before', 'during', 'after'] as const
type Point = { at: number; when: (typeof WHEN)[number] }

const update = (repo: Repo, fake: FakeFolder) =>
  updateFolder(repo, fake.folder, { confirmLoss: async () => true, password: async old => old ?? fake.folder.newKey('cavallo blu'), progress: () => {}, signal: new AbortController().signal })

const add = async (db: SessionDb, fake: FakeFolder, id: string, over: object = {}) => {
  const text = `contenuto di ${id}`
  fake.app.set(`${id}.pdf`, text)
  // La grandezza vera: una copia intera ma non segnata si riconosce da quella.
  await putDocumentRow(db, { id, name: id, fileName: `${id}.pdf`, size: new TextEncoder().encode(text).length, ...over })
}

/** Una cartella già aggiornata, e poi di tutto: un file nuovo, uno rinominato, due che si scambiano il nome, uno eliminato, uno reso riservato, uno svelato, note. */
async function scenario() {
  const { db, repo } = await freshRepo()
  const fake = fakeFolder()
  for (const id of ['Fermo', 'Rinominato', 'Eliminato', 'NomeSegreto', 'X', 'Y']) await add(db, fake, id)
  await add(db, fake, 'Protetto', { reserved: true })
  await add(db, fake, 'Svelato', { reserved: true })
  await putNoteRow(db, { id: 'n', title: 'Nota', reserved: true })
  await putNoteRow(db, { id: 'n2', title: 'TitoloSegreto' })
  expect(await update(repo, fake)).toMatchObject({ kind: 'done' })
  const before = await contents(fake)
  await add(db, fake, 'Nuovo')
  // prende il nome che un altro sta per lasciare
  await add(db, fake, 'Nuovo 2', { name: 'Rinominato' })
  fake.app.set('foto.pdf', 'contenuto di foto')
  await putImageRow(db, { id: 'foto', name: 'foto', fileName: 'foto.pdf', reserved: true })
  await repo.updateDocument('Rinominato', { name: 'Con un altro nome' })
  await repo.updateDocument('X', { name: 'Y' })
  await repo.updateDocument('Y', { name: 'X' })
  await db.documents.delete('Eliminato')
  await repo.updateDocument('NomeSegreto', { reserved: true })
  await repo.updateDocument('Svelato', { reserved: false })
  await db.notes.update('n2', { reserved: true })
  fake.revive()
  return { db, repo, fake, before }
}

/** Quello che si ripristinerebbe adesso: i dati, e il contenuto di ogni file, che deve esserci. */
async function contents(fake: FakeFolder) {
  const { read } = await loadIndex(fake.folder, 'mine')
  if (read.kind !== 'ok') throw new Error(`indice ${read.kind}`)
  const { index } = read
  const text = (path: string) => fake.read(path)
  const sealed = index.sealedData ? readSealed(unseal(text(index.sealedData)!, index.sealedData, index.lock!.keyId)!) : null
  const { data, files } = joinIndex(index, sealed)
  const out: Record<string, string | null> = {}
  for (const [id, f] of Object.entries(files)) {
    const path = [f.path, f.was].find(p => p && text(p) !== null)
    out[id] = path === undefined ? null : f.keyId ? unseal(text(path)!, path, f.keyId) : text(path)
  }
  const names = Object.fromEntries(data.documents.map(d => [d.id, `${d.name}${d.reserved ? ' (r)' : ''}`]))
  return { out, names, notes: data.notes.map(n => n.id + n.reserved).sort() }
}

/** Com'è la cartella, a meno dei nomi a caso dei cifrati e dei numeri: dopo un'interruzione un nome può essersi già liberato, e il «(2)» non serve. */
const shape = (fake: FakeFolder) => fake.paths().map(p => (p.startsWith('Riservati/') ? 'Riservati/*' : p.replace(/ \(\d\)/, ''))).sort()

/** Dopo un'interruzione, la cartella contiene per intero lo stato di prima o quello nuovo. */
async function expectWhole(fake: FakeFolder, before: object, after: object, label: string) {
  const now = await contents(fake)
  expect([JSON.stringify(before), JSON.stringify(after)], label).toContain(JSON.stringify(now))
}

/** Il giro mai interrotto, con cui confrontare gli altri. */
async function clean() {
  const { repo, fake, before } = await scenario()
  fake.die(1e9, 'before')
  expect(await update(repo, fake)).toEqual({ kind: 'done', missed: [] })
  return { ops: fake.ops, before, after: await contents(fake), shape: shape(fake) }
}

async function crashAt(points: Point[], good: Awaited<ReturnType<typeof clean>>) {
  const label = points.map(p => `${p.at} ${p.when}`).join(', poi ')
  const { repo, fake } = await scenario()
  for (const p of points) {
    fake.die(p.at, p.when)
    const result = await update(repo, fake)
    fake.revive()
    // Il secondo punto può cadere dopo la fine: allora non c'è stata nessuna interruzione.
    if (result.kind === 'stopped') expect(result.why, label).toBe('missing')
    await expectWhole(fake, good.before, good.after, label)
  }
  expect(await update(repo, fake), label).toEqual({ kind: 'done', missed: [] })
  expect(await contents(fake), label).toEqual(good.after)
  expect(shape(fake), label).toEqual(good.shape)
  for (const path of fake.paths()) expect(path + fake.read(path), label).not.toMatch(/segreto/i)
  const journal = await repo.getSetting<FolderJournal>('folderJournal', null as never)
  expect(journal, label).toMatchObject({ interrupted: false, copying: [], cleanup: [] })
}

test('lo scenario fa di tutto', async () => {
  const good = await clean()
  expect(good.ops).toBeGreaterThan(15)
  expect(good.shape).toEqual([
    '.nomedia', 'LEGGIMI.txt', 'Leggere/Con un altro nome.pdf', 'Leggere/Fermo.pdf', 'Leggere/Nuovo.pdf', 'Leggere/Rinominato.pdf', 'Leggere/Svelato.pdf', 'Leggere/X.pdf', 'Leggere/Y.pdf',
    'Riservati/*', 'Riservati/*', 'Riservati/*', 'Riservati/*', 'SessionTracker.json',
  ])
})

test.each(WHEN)('interrotto %s ogni operazione', async when => {
  const good = await clean()
  for (let at = 1; at <= good.ops; at++) await crashAt([{ at, when }], good)
}, 60_000)

test('interrotto due volte di fila', async () => {
  const good = await clean()
  for (let a = 1; a <= good.ops; a += 2) for (let b = 1; b <= good.ops; b += 3) await crashAt([{ at: a, when: WHEN[(a + b) % 3] }, { at: b, when: WHEN[b % 3] }], good)
}, 60_000)

test('annullato due volte su due file diversi: alla fine ci sono tutti e due, e l\'indice non nomina niente che manca', async () => {
  const { db, repo } = await freshRepo()
  const fake = fakeFolder()
  await add(db, fake, 'A')
  await add(db, fake, 'B')
  for (const id of ['A', 'B']) {
    const abort = new AbortController()
    fake.during = name => {
      if (name === `${id}.pdf`) abort.abort()
    }
    const hooks = { confirmLoss: async () => true, password: async () => null, progress: () => {}, signal: abort.signal }
    expect(await updateFolder(repo, fake.folder, hooks)).toEqual({ kind: 'stopped', why: 'cancelled' })
  }
  fake.during = null
  expect(await update(repo, fake)).toEqual({ kind: 'done', missed: [] })
  expect((await contents(fake)).out).toEqual({ A: 'contenuto di A', B: 'contenuto di B' })
})

test('il primo backup interrotto ovunque: poi finisce, senza doppioni', async () => {
  const start = async () => {
    const { db, repo } = await freshRepo()
    const fake = fakeFolder()
    await add(db, fake, 'A')
    await add(db, fake, 'BSegreto', { reserved: true })
    return { repo, fake }
  }
  const whole = await start()
  whole.fake.die(1e9, 'before')
  await update(whole.repo, whole.fake)
  for (let at = 1; at <= whole.fake.ops; at++) {
    for (const when of WHEN) {
      const { repo, fake } = await start()
      fake.die(at, when)
      await update(repo, fake)
      fake.revive()
      expect(await update(repo, fake), `${at} ${when}`).toEqual({ kind: 'done', missed: [] })
      expect(shape(fake), `${at} ${when}`).toEqual(shape(whole.fake))
    }
  }
}, 60_000)

/**
 * «Aggiorna backup» (ui/folderUpdate.ts) con una cartella finta: cosa si copia, si cifra, si rinomina e si toglie, le domande prima di cominciare,
 * e cosa succede se la cartella non è quella che ci si aspetta. Le interruzioni sono in folder-crash.test.ts.
 */
import { INDEX, joinIndex, readIndex, readSealed } from '../../src/core/folderIndex'
import type { FolderJournal } from '../../src/core/folderPlan'
import { updateFolder, type UpdateHooks } from '../../src/ui/folderUpdate'
import { freshRepo, putAudioRow, putDocumentRow, putImageRow, putNoteRow, putTask } from '../db/helpers'
import { FolderError } from '../../src/platform/backupFolder'
import { disk, fakeFolder, unseal } from './fakeFolder'

async function setup() {
  const { db, repo } = await freshRepo()
  const fake = fakeFolder()
  const hooks = {
    confirmLoss: vi.fn(async (_: string) => true),
    password: vi.fn(async (_: unknown) => fake.folder.newKey('cavallo blu')) as unknown as ReturnType<typeof vi.fn<UpdateHooks['password']>>,
    progress: vi.fn(),
    signal: new AbortController().signal,
  }
  /** Una scheda con il suo file nell'app. */
  const add = async (id: string, over: object = {}, put: typeof putDocumentRow = putDocumentRow) => {
    fake.app.set(`${id}.pdf`, `contenuto di ${id}`)
    return put(db, { id, name: id, fileName: `${id}.pdf`, ...over })
  }
  const update = (over: Partial<UpdateHooks> = {}) => {
    fake.log.length = 0
    return updateFolder(repo, fake.folder, { ...hooks, ...over })
  }
  const journal = () => repo.getSetting<FolderJournal>('folderJournal', null as never)
  const index = () => {
    const read = readIndex(fake.read(INDEX))
    if (read.kind !== 'ok') throw new Error(read.kind)
    return read.index
  }
  /** Tutto l'indice, con la parte cifrata. */
  const whole = async () => {
    const i = index()
    const sealed = i.sealedData ? readSealed(unseal(fake.read(i.sealedData)!, i.sealedData, i.lock!.keyId)!) : null
    return joinIndex(i, sealed)
  }
  const copied = () => fake.log.filter(l => l.startsWith('copy '))
  return { db, repo, fake, hooks, add, update, journal, index, whole, copied }
}
/** Le note e le schede riservate di questi test hanno tutte «Segret» da qualche parte. */
const SECRET = /segret/i
const plainPaths = (paths: string[]) => paths.filter(p => !p.startsWith('Riservati/'))

test('la prima volta: file nelle sottocartelle, LEGGIMI, .nomedia e indice; i riservati solo cifrati', async () => {
  const { db, fake, hooks, add, update, journal, whole } = await setup()
  await add('Reti')
  await add('Lavagna', { fileName: 'Lavagna.pdf' }, putImageRow as never)
  await add('PdfSegreto', { reserved: true })
  await putNoteRow(db, { title: 'NotaSegreta', reserved: true })
  await putNoteRow(db, { text: 'Spesa' })
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  expect(plainPaths(fake.paths())).toEqual(['.nomedia', 'Immagini/Lavagna.pdf', 'LEGGIMI.txt', 'Leggere/Reti.pdf', 'SessionTracker.json'].sort())
  // il file riservato e i dati riservati
  expect(fake.paths().filter(p => p.startsWith('Riservati/'))).toHaveLength(2)
  expect(fake.read('.nomedia')).toBe((await journal()).folderId)
  expect(fake.read('Leggere/Reti.pdf')).toBe('contenuto di Reti')
  const { data, files } = await whole()
  expect(data.documents.map(d => d.id).sort()).toEqual(['Lavagna', 'PdfSegreto', 'Reti'])
  expect(data.notes).toHaveLength(2)
  expect(unseal(fake.read(files.PdfSegreto.path)!, files.PdfSegreto.path, files.PdfSegreto.keyId!)).toBe('contenuto di PdfSegreto')
  expect(hooks.password).toHaveBeenCalledTimes(1)
  expect(hooks.password).toHaveBeenCalledWith(null)
  expect(hooks.confirmLoss).not.toHaveBeenCalled()
})

test('niente di riservato si legge nella cartella, né nei nomi né nei contenuti', async () => {
  const { db, fake, add, update } = await setup()
  await add('Reti')
  await add('PdfSegreto', { reserved: true })
  await add('ImmagineSegreta', { reserved: true, thumb: 'data:Segreta' }, putImageRow as never)
  await putNoteRow(db, { title: 'NotaSegreta', text: 'TestoSegreto', reserved: true, deletedAt: Date.now() })
  await update()
  for (const path of fake.paths()) {
    expect(path).not.toMatch(SECRET)
    expect(fake.read(path)).not.toMatch(SECRET)
  }
})

test('la seconda volta non copia niente e non richiede la password; la data cambia', async () => {
  const { repo, fake, hooks, add, update, copied } = await setup()
  await add('Reti')
  await add('Segreto', { reserved: true })
  await update()
  await repo.setSetting('lastFolderBackupAt', 1)
  fake.revive()
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  expect(copied()).toEqual([])
  expect(hooks.password).toHaveBeenCalledTimes(1)
  expect(await repo.getSetting('lastFolderBackupAt', 0)).toBe(+new Date(2026, 11, 9, 10))
  // i dati riservati si riscrivono in un file nuovo, e quello di prima si toglie
  expect(fake.paths().filter(p => p.startsWith('Riservati/'))).toHaveLength(2)
})

test('rinominato, nel Cestino, eliminato per sempre, tornato in chiaro', async () => {
  const { db, repo, fake, add, update, copied, whole } = await setup()
  for (const id of ['A', 'Cestinato', 'Eliminato']) await add(id)
  await add('Svelato', { reserved: true })
  await update()
  await repo.updateDocument('A', { name: 'Nuovo nome' })
  await repo.deleteDocument('Cestinato')
  await db.documents.delete('Eliminato')
  await repo.updateDocument('Svelato', { reserved: false })
  await update()
  expect(plainPaths(fake.paths())).toEqual(['.nomedia', 'LEGGIMI.txt', 'Leggere/Cestinato.pdf', 'Leggere/Nuovo nome.pdf', 'Leggere/Svelato.pdf', 'SessionTracker.json'].sort())
  expect(fake.paths().filter(p => p.startsWith('Riservati/'))).toEqual([])
  expect(copied()).toEqual(['copy Leggere/Svelato.pdf'])
  expect(fake.read('Leggere/Nuovo nome.pdf')).toBe('contenuto di A')
  const { files } = await whole()
  expect(files.A).toMatchObject({ path: 'Leggere/Nuovo nome.pdf', was: 'Leggere/A.pdf' })
})

test('diventato riservato: entra cifrato, e la copia in chiaro si toglie solo dopo l\'indice', async () => {
  const { repo, fake, add, update } = await setup()
  await add('ReteSegreta')
  await update()
  expect(fake.paths()).toContain('Leggere/ReteSegreta.pdf')
  await repo.updateDocument('ReteSegreta', { reserved: true })
  await update()
  for (const path of fake.paths()) expect(path + fake.read(path)).not.toMatch(SECRET)
  const swapped = fake.log.findIndex(l => l.startsWith('rename SessionTracker.json.parziale'))
  expect(fake.log.indexOf('remove Leggere/ReteSegreta.pdf')).toBeGreaterThan(swapped)
})

test('la password è nel diario prima del primo file cifrato, e la chiave resta sul telefono', async () => {
  const { fake, add, update, journal } = await setup()
  await add('Segreto', { reserved: true })
  let locked: unknown = null
  fake.during = async () => void (locked = (await journal()).lock)
  await update()
  expect(locked).toMatchObject({ keyId: fake.keptKey })
})

test('password annullata: niente cambia', async () => {
  const { repo, fake, hooks, add, update } = await setup()
  await add('Reti')
  await add('Segreto', { reserved: true })
  hooks.password.mockResolvedValueOnce(null)
  expect(await update()).toEqual({ kind: 'declined' })
  expect(fake.paths()).toEqual([])
  expect(await repo.getSetting('lastFolderBackupAt', null)).toBeNull()
})

test('se il telefono ha perso la chiave si chiede la password di prima; con una nuova i riservati si ricopiano', async () => {
  const { fake, hooks, add, update, journal, copied } = await setup()
  await add('Segreto', { reserved: true })
  await update()
  const { lock } = await journal()
  fake.loseKey()
  hooks.password.mockImplementationOnce(async old => {
    await fake.folder.unlock(old!, 'cavallo blu')
    return old
  })
  await update()
  expect(hooks.password).toHaveBeenLastCalledWith(lock)
  expect(copied()).toEqual([])
  fake.loseKey()
  await update()
  expect(copied()).toHaveLength(1)
  expect((await journal()).lock!.keyId).not.toBe(lock!.keyId)
  expect(fake.paths().filter(p => p.startsWith('Riservati/'))).toHaveLength(2)
})

test('spazio: conta solo quello che si copia, più 200 MB', async () => {
  const { fake, add, update } = await setup()
  await add('Reti', { size: 1e9 })
  fake.free = { folder: 1.1e9, phone: 1 }
  expect(await update()).toEqual({ kind: 'noRoom', text: 'Spazio insufficiente: servono 1,2 GB, liberi 1,1 GB.' })
  expect(fake.paths()).toEqual([])
  fake.free = { folder: null, phone: 1 }
  expect(await update()).toMatchObject({ kind: 'done' })
  fake.free = { folder: 0, phone: 1 }
  expect(await update()).toMatchObject({ kind: 'done' })
})

test('se toglierebbe più di 10 file lo chiede; con no non cambia niente', async () => {
  const { db, fake, hooks, add, update } = await setup()
  await add('Resta')
  for (let i = 0; i < 11; i++) await add(`v${i}`)
  await update()
  for (let i = 0; i < 11; i++) await db.documents.delete(`v${i}`)
  const before = fake.paths()
  hooks.confirmLoss.mockResolvedValueOnce(false)
  expect(await update()).toEqual({ kind: 'declined' })
  expect(hooks.confirmLoss).toHaveBeenCalledWith("Dalla cartella verranno tolti 11 file che non sono più nell'app.")
  expect(fake.log).toEqual([])
  expect(fake.paths()).toEqual(before)
  await update()
  expect(plainPaths(fake.paths())).toHaveLength(4)
})

test('contano anche le note riservate e le task', async () => {
  const { db, hooks, update } = await setup()
  for (let i = 0; i < 8; i++) await putNoteRow(db, { reserved: true })
  for (let i = 0; i < 4; i++) await putTask(db, 't')
  await putNoteRow(db)
  await update()
  await db.notes.filter(n => n.reserved).delete()
  await db.tasks.clear()
  await update()
  expect(hooks.confirmLoss).toHaveBeenCalledWith("Dalla cartella verranno tolte 8 note e 4 task che non sono più nell'app.")
})

test('app vuota e cartella piena: non comincia', async () => {
  const { db, fake, add, update } = await setup()
  await add('Reti')
  await update()
  await db.documents.clear()
  expect(await update()).toMatchObject({ kind: 'emptyApp', index: { exportedAt: +new Date(2026, 11, 9, 10) } })
  expect(fake.log).toEqual([])
})

test('ci ha scritto un\'altra installazione, o il diario non c\'è più: non ci scrive', async () => {
  const { repo, fake, add, update, journal } = await setup()
  await add('Reti')
  await update()
  const mine = await journal()
  await repo.setSetting('folderJournal', { ...mine, writerId: 'altro telefono' })
  expect(await update()).toMatchObject({ kind: 'foreign' })
  await repo.setSetting('folderJournal', null)
  expect(await update()).toMatchObject({ kind: 'foreign' })
  expect(fake.log).toEqual([])
})

test('un backup di un\'app più nuova non si tocca', async () => {
  const { fake, add, update } = await setup()
  await add('Reti')
  await update()
  fake.write(INDEX, JSON.stringify({ ...JSON.parse(fake.read(INDEX)!), format: 2 }))
  expect(await update()).toEqual({ kind: 'newer' })
  expect(fake.log).toEqual([])
})

test('indice rovinato nella propria cartella: si mette da parte e si riscrive, senza ricopiare i file', async () => {
  const { fake, add, update, copied, index } = await setup()
  await add('Reti')
  await update()
  fake.write(INDEX, '{"rotto')
  expect(await update()).toMatchObject({ kind: 'done' })
  expect(fake.read('SessionTracker (rovinato).json')).toBe('{"rotto')
  expect(copied()).toEqual([])
  expect(index().files.Reti.path).toBe('Leggere/Reti.pdf')
  fake.write(INDEX, 'ancora')
  await update()
  expect(fake.read('SessionTracker (rovinato) (2).json')).toBe('ancora')
})

test('un file che non si copia si dice per nome, gli altri entrano e il backup vale', async () => {
  const { repo, fake, add, update, journal } = await setup()
  await add('Reti')
  await add('Rotto')
  await add('Perso')
  fake.broken.set('Rotto.pdf', 'FAILED')
  fake.app.delete('Perso.pdf')
  const result = await update()
  expect(result).toMatchObject({ kind: 'done' })
  expect((result as { missed: string[] }).missed.sort()).toEqual(['Perso', 'Rotto'])
  expect(fake.paths()).toContain('Leggere/Reti.pdf')
  expect(await repo.getSetting('lastFolderBackupAt', 0)).toBeGreaterThan(0)
  expect(await journal()).toMatchObject({ missed: { Rotto: 'failed', Perso: 'gone' }, interrupted: false })
  // Se un pezzo fosse rimasto lì, il giro dopo sa che è da togliere.
  expect((await journal()).copying.map(f => f.path).sort()).toEqual(['Leggere/Perso.pdf', 'Leggere/Rotto.pdf'])
  // sistemato, entra al giro dopo
  fake.broken.clear()
  expect(await update()).toEqual({ kind: 'done', missed: ['Perso'] })
  expect(fake.paths()).toContain('Leggere/Rotto.pdf')
})

test('un «File mancante» che nella cartella c\'è ci resta, anche se intanto è diventato riservato', async () => {
  const { repo, fake, add, update } = await setup()
  await add('Reti')
  await add('Altro')
  await update()
  fake.app.clear()
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  await repo.updateDocument('Altro', { reserved: true })
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  expect(fake.read('Leggere/Reti.pdf')).toBe('contenuto di Reti')
  // l'unica copia che esiste: in chiaro, ma non si butta
  expect(fake.read('Leggere/Altro.pdf')).toBe('contenuto di Altro')
})

test.each(['MISSING', 'DENIED', 'NO_SPACE'] as const)('%s mentre copia: si ferma, e non scrive l\'indice', async code => {
  const { repo, fake, add, update, journal } = await setup()
  await add('A')
  await add('B')
  fake.broken.set('B.pdf', code)
  const why = { MISSING: 'missing', DENIED: 'denied', NO_SPACE: 'space' }[code]
  expect(await update()).toEqual({ kind: 'stopped', why })
  expect(fake.read(INDEX)).toBeNull()
  expect((await journal()).interrupted).toBe(true)
  expect(await repo.getSetting('lastFolderBackupAt', null)).toBeNull()
})

test('annullato: si ferma lì, e rifacendolo riparte dai file che mancano', async () => {
  const { fake, add, update, copied } = await setup()
  for (const id of ['A', 'B', 'C']) await add(id)
  const stop = new AbortController()
  fake.during = fileName => void (fileName === 'B.pdf' && stop.abort())
  expect(await update({ signal: stop.signal })).toEqual({ kind: 'stopped', why: 'cancelled' })
  expect(copied()).toEqual(['copy Leggere/A.pdf'])
  fake.during = null
  expect(await update()).toMatchObject({ kind: 'done' })
  expect(copied()).toEqual(['copy Leggere/B.pdf', 'copy Leggere/C.pdf'])
})

test('la cartella non c\'è, o il permesso è stato tolto', async () => {
  const { fake, add, update } = await setup()
  await add('A')
  fake.mineDisk!.state = 'missing'
  expect(await update()).toEqual({ kind: 'stopped', why: 'missing' })
  fake.mineDisk!.state = 'denied'
  expect(await update()).toEqual({ kind: 'stopped', why: 'denied' })
})

test('aggiunto, rinominato o reso riservato mentre copia: nell\'indice è giusto', async () => {
  const { repo, fake, add, update, whole } = await setup()
  await add('A')
  await add('B')
  await add('DopoSegreto')
  await add('PrimaSegreto')
  fake.during = async fileName => {
    if (fileName !== 'B.pdf') return
    fake.during = null
    await repo.updateDocument('A', { name: 'A nuovo' })
    // uno già copiato e uno ancora da copiare
    await repo.updateDocument('DopoSegreto', { reserved: true })
    await repo.updateDocument('A', { reserved: false })
    await add('Arrivato')
  }
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  const { data, files } = await whole()
  expect(data.documents).toHaveLength(5)
  expect(plainPaths(fake.paths()).filter(p => p.includes('/'))).toEqual(['Leggere/A nuovo.pdf', 'Leggere/Arrivato.pdf', 'Leggere/B.pdf', 'Leggere/PrimaSegreto.pdf'])
  expect(files.DopoSegreto.keyId).toBeDefined()
})

test('uno già copiato in chiaro diventa riservato mentre si copia il resto: alla fine in chiaro non c\'è', async () => {
  const { repo, fake, add, update } = await setup()
  await add('ASegreto')
  await add('B')
  fake.during = async fileName => void (fileName === 'B.pdf' && (await repo.updateDocument('ASegreto', { reserved: true })))
  await update()
  for (const path of fake.paths()) expect(path + fake.read(path)).not.toMatch(SECRET)
})

test('eliminato per sempre mentre lo si copia: non manca niente, e la sua copia sparisce', async () => {
  const { db, fake, add, update } = await setup()
  await add('A')
  await add('B')
  await add('C')
  fake.during = async fileName => {
    if (fileName === 'A.pdf') await db.documents.delete('A')
    if (fileName === 'B.pdf') {
      await db.documents.delete('B')
      fake.app.delete('B.pdf')
    }
  }
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  expect(fake.paths().filter(p => p.startsWith('Leggere/'))).toEqual(['Leggere/C.pdf'])
})

test('un file cancellato a mano dalla cartella si ricopia', async () => {
  const { fake, add, update, copied } = await setup()
  await add('A')
  await update()
  fake.drop('Leggere/A.pdf')
  await update()
  expect(copied()).toEqual(['copy Leggere/A.pdf'])
})

test('un file della cartella cambiato a mano resta, e l\'originale torna con un altro nome', async () => {
  const { db, fake, add, update } = await setup()
  await add('A')
  await add('B')
  await update()
  fake.write('Leggere/A.pdf', 'contenuto di A, con i miei appunti')
  // stessa grandezza, contenuto diverso: se ne accorge quando dovrebbe toglierlo
  fake.write('Leggere/B.pdf', 'contenuto di X')
  await db.documents.delete('B')
  expect(await update()).toMatchObject({ kind: 'done' })
  expect(fake.read('Leggere/A.pdf')).toBe('contenuto di A, con i miei appunti')
  expect(fake.read('Leggere/A (2).pdf')).toBe('contenuto di A')
  expect(fake.read('Leggere/B.pdf')).toBe('contenuto di X')
})

test('i file di altri non si toccano mai, nemmeno .nomedia e LEGGIMI', async () => {
  const { fake, add, update } = await setup()
  fake.write('Leggere/A.pdf', 'di un altro')
  fake.write('LEGGIMI.txt', 'mio')
  fake.write('.nomedia', 'mio')
  await add('A')
  await update()
  await update()
  expect(fake.read('Leggere/A.pdf')).toBe('di un altro')
  expect(fake.read('LEGGIMI.txt')).toBe('mio')
  expect(fake.read('.nomedia')).toBe('mio')
  expect(fake.read('Leggere/A (2).pdf')).toBe('contenuto di A')
})

test('l\'avanzamento: il nome di un riservato non si dice, e la parte fatta cresce', async () => {
  const { fake, hooks, add, update } = await setup()
  await add('Lezione 3', { size: 100, createdAt: 1 })
  await add('Segreto', { reserved: true, size: 300, createdAt: 2 }, putAudioRow as never)
  await update()
  const told = hooks.progress.mock.calls.map(([p]) => p)
  expect(told[0]).toEqual({ text: 'Copio «Lezione 3»…', count: '1 di 2', fraction: 0 })
  expect(told).toContainEqual({ text: 'Copio «Lezione 3»…', count: '1 di 2', fraction: 0.125 })
  expect(told).toContainEqual({ text: 'Copio un file riservato…', count: '2 di 2', fraction: 0.625 })
  expect(fake.awake).toBe(false)
})

test('password cambiata, ma app chiusa prima di segnarlo: vale quella nella cartella', async () => {
  const { repo, fake, add, update, index, journal } = await setup()
  await add('Segreto', { reserved: true })
  await update()
  const lock = await fake.folder.changePassword(index().lock!.keyId, 'gatto verde')
  await repo.setSetting('folderJournal', { ...(await journal()), pendingLock: lock })
  fake.write(INDEX, JSON.stringify({ ...index(), lock }))
  await update()
  expect(index().lock).toEqual(lock)
  expect(await journal()).toMatchObject({ lock })
  expect(await journal()).not.toHaveProperty('pendingLock')
})

/** Una copia della cartella com'è adesso, come quella tenuta sul computer. */
function snapshot(fake: ReturnType<typeof fakeFolder>) {
  const old = disk('Copia')
  for (const [key, item] of fake.mineDisk!.items) old.items.set(key, { ...item })
  return old
}

test('torna una copia vecchia della cartella: ciò che intanto è riservato, eliminato o rinominato non ci resta', async () => {
  const { db, repo, fake, add, update, whole } = await setup()
  await add('Diario')
  await add('Reti')
  await add('Buttato')
  await add('GiaProtetto', { reserved: true })
  await update()
  const old = snapshot(fake)
  await repo.updateDocument('Diario', { reserved: true })
  await repo.updateDocument('Reti', { name: 'Reti nuove' })
  await repo.updateDocument('GiaProtetto', { reserved: false })
  await db.documents.delete('Buttato')
  await update()
  fake.mineDisk = old
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  expect(plainPaths(fake.paths())).toEqual(['.nomedia', 'LEGGIMI.txt', 'Leggere/GiaProtetto.pdf', 'Leggere/Reti nuove.pdf', 'SessionTracker.json'])
  // Diario e i dati riservati: il cifrato di prima di GiaProtetto non serve più
  expect(fake.paths().filter(p => p.startsWith('Riservati/'))).toHaveLength(2)
  expect(Object.keys((await whole()).files).sort()).toEqual(['Diario', 'GiaProtetto', 'Reti'])
})

test('copia vecchia dove lo stesso nome era di un altro file, grande uguale: nell\'indice finisce quello giusto', async () => {
  const { repo, fake, add, update, index } = await setup()
  await add('Aaa', { name: 'Stesso' })
  await update()
  const old = snapshot(fake)
  await repo.updateDocument('Aaa', { name: 'Altro' })
  await update()
  await add('Bbb', { name: 'Stesso' })
  await update()
  fake.mineDisk = old
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  for (const id of ['Aaa', 'Bbb']) expect(fake.read(index().files[id].path)).toBe(`contenuto di ${id}`)
  expect(fake.paths().filter(p => p.startsWith('Leggere/'))).toHaveLength(2)
})

test('copia vecchia con dentro ancora da togliere una copia in chiaro: lo sa solo la parte cifrata, e si toglie', async () => {
  const { repo, fake, add, update } = await setup()
  await add('Diario')
  await add('Paga', { reserved: true })
  await update()
  await repo.updateDocument('Diario', { reserved: true })
  // Si ferma appena scritto l'indice: Leggere/Diario.pdf è ancora lì.
  const remove = fake.folder.remove
  fake.folder.remove = async () => {
    throw new FolderError('MISSING')
  }
  await update()
  fake.folder.remove = remove
  const old = snapshot(fake)
  expect(old.items.has('leggere/diario.pdf')).toBe(true)
  await update()
  fake.mineDisk = old
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  expect(fake.read('Leggere/Diario.pdf')).toBeNull()
})

test('una copia vecchia con la password di prima: vale quella di adesso', async () => {
  const { fake, repo, add, update, index, journal } = await setup()
  await add('Paga', { reserved: true })
  await update()
  const old = snapshot(fake)
  const lock = await fake.folder.changePassword((await journal()).lock!.keyId, 'quella nuova')
  await repo.setSetting('folderJournal', { ...(await journal()), lock })
  fake.mineDisk = old
  expect(await update()).toEqual({ kind: 'done', missed: [] })
  expect(index().lock).toEqual(lock)
  expect((await journal()).lock).toEqual(lock)
})

test('le copie in chiaro si tolgono prima di rinominare: una rinomina che non riesce non le lascia lì', async () => {
  const { repo, fake, add, update } = await setup()
  await add('Diario')
  await add('Reti')
  await update()
  await repo.updateDocument('Diario', { reserved: true })
  await repo.updateDocument('Reti', { name: 'Reti nuove' })
  const rename = fake.folder.rename
  fake.folder.rename = async (from, to) => {
    if (from.startsWith('Leggere/')) throw new FolderError('FAILED')
    return rename(from, to)
  }
  expect(await update()).toEqual({ kind: 'stopped', why: 'failed' })
  expect(fake.read('Leggere/Diario.pdf')).toBeNull()
})

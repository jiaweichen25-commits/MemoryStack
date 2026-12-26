/**
 * Una cartella di backup in memoria, con la stessa interfaccia di platform/backupFolder.ts: per provare aggiornamento e ripristino senza Android.
 * I nomi si scontrano come sul telefono (maiuscole e accenti non contano), i cifrati portano scritto con quale chiave e quale nome si aprono, e
 * `die` spegne tutto a una certa operazione, come se la cartella sparisse o l'app venisse chiusa. I file dell'app sono in `app`, per nome.
 */
import { type FolderFile, type Lock, pathKey } from '../../src/core/folderPlan'
import { type BackupFolder, FolderError, type FolderErrorCode, type Place, type Where } from '../../src/platform/backupFolder'

interface Item {
  path: string
  text: string
  modified: number
}

/** Una cartella su un telefono o una chiavetta. */
export interface Disk {
  place: Place
  items: Map<string, Item>
  state: 'ok' | 'missing' | 'denied'
}

export const disk = (name = 'Documents', over: Partial<Place> = {}): Disk => ({ place: { name, onPhone: true, inside: true, ...over }, items: new Map(), state: 'ok' })

const SEAL = 'CIFRATO'
const encode = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))
const decode = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text), c => c.charCodeAt(0)))
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const seal = (text: string, path: string, keyId: string) => [SEAL, keyId, nameOf(path), encode(text)].join('|')
const bytesOf = (text: string) => new TextEncoder().encode(text).length

/** Apre un cifrato finto; null se la chiave o il nome non sono i suoi. */
export function unseal(text: string, path: string, keyId: string): string | null {
  const [mark, key, name, body] = text.split('|')
  return mark === SEAL && key === keyId && name === nameOf(path) ? decode(body) : null
}

export function fakeFolder() {
  /** Quello che i test guardano e cambiano. */
  const fake = {
    /** I file importati nell'app: nome → contenuto. */
    app: new Map<string, string>(),
    /** I file dell'app che non si copiano, e perché. */
    broken: new Map<string, FolderErrorCode>(),
    mineDisk: disk() as Disk | null,
    pickedDisk: null as Disk | null,
    /** La cartella che l'utente sceglierà; null: annulla. */
    nextPick: null as Disk | null,
    free: { folder: 50e9, phone: 50e9 } as { folder: number | null; phone: number },
    awake: false,
    /** Le operazioni fatte, in ordine, e quante dall'ultimo die o revive. */
    log: [] as string[],
    ops: 0,
    /** La chiave che tiene il telefono. */
    keptKey: null as string | null,
    /** Qualcosa che succede mentre si copia un file. */
    during: null as ((fileName: string, path: string) => void | Promise<void>) | null,
  }

  let clock = 1000
  let death: { at: number; when: 'before' | 'during' | 'after' } | null = null
  let dead = false
  let cancelled = false
  /** Le chiavi in memoria. */
  let open = new Set<string>()

  const fail = (code: FolderErrorCode): never => {
    throw new FolderError(code)
  }
  const at = (where: Where): Disk => {
    const found = where === 'mine' ? fake.mineDisk : fake.pickedDisk
    if (dead || !found || found.state === 'missing') return fail('MISSING')
    return found.state === 'denied' ? fail('DENIED') : found
  }
  /** Un'operazione che cambia qualcosa: `half` la lascia a metà. */
  function op<T>(name: string, run: () => T, half: () => void = () => {}): T {
    if (dead) fail('MISSING')
    fake.ops++
    fake.log.push(name)
    const now = death?.at === fake.ops ? death.when : null
    if (now) dead = true
    if (now === 'before') fail('MISSING')
    if (now === 'during') {
      half()
      fail('MISSING')
    }
    const out = run()
    if (now === 'after') fail('MISSING')
    return out
  }
  const put = (d: Disk, path: string, text: string) => d.items.set(pathKey(path), { path, text, modified: ++clock })
  const file = (d: Disk, path: string, plain: string, keyId?: string): FolderFile => {
    const item = d.items.get(pathKey(path))!
    return { path: item.path, size: bytesOf(item.text), modified: item.modified, sha256: 'sha:' + plain, ...(keyId && { keyId }) }
  }
  const needKey = (keyId: string) => {
    if (!open.has(keyId) && fake.keptKey !== keyId) fail('NO_KEY')
  }
  const lockOf = (keyId: string, password: string): Lock => ({ keyId, kdf: 'PBKDF2-HMAC-SHA256', rounds: 600_000, salt: 's' + ++clock, iv: 'i', key: encode(password) })

  const folder: BackupFolder = {
    available: () => true,
    pick: async () => {
      fake.pickedDisk = fake.nextPick
      return fake.nextPick && { ...fake.nextPick.place }
    },
    adopt: async () => op('adopt', () => void (fake.mineDisk = at('picked'))),
    mine: async () => fake.mineDisk && { place: { ...fake.mineDisk.place }, state: dead ? 'missing' : fake.mineDisk.state },
    list: async where => [...at(where).items.values()].map(i => ({ path: i.path, size: bytesOf(i.text), modified: i.modified })),
    readText: async (where, path) => at(where).items.get(pathKey(path))?.text ?? null,
    writeText: async (path, text) => op(`write ${path}`, () => void put(at('mine'), path, text), () => put(at('mine'), path, text.slice(0, text.length / 2))),
    discard: async path => op(`discard ${path}`, () => void at('mine').items.delete(pathKey(path))),
    sealText: async (path, text, keyId) => {
      needKey(keyId)
      const sealed = seal(text, path, keyId)
      return op(`seal ${path}`, () => {
        const d = at('mine')
        if (d.items.has(pathKey(path))) fail('FAILED')
        put(d, path, sealed)
        return file(d, path, text, keyId)
      }, () => put(at('mine'), path, sealed.slice(0, 20)))
    },
    openText: async (where, path, keyId) => {
      const item = at(where).items.get(pathKey(path)) ?? fail('NOT_FOUND')
      needKey(keyId)
      return unseal(item.text, path, keyId) ?? fail('DAMAGED')
    },
    copyIn: async (fileName, path, keyId, onProgress) => {
      cancelled = false
      await fake.during?.(fileName, path)
      if (cancelled) fail('CANCELLED')
      const text = fake.app.get(fileName) ?? fail('NOT_FOUND')
      const bad = fake.broken.get(fileName)
      if (bad) fail(bad)
      if (keyId !== null) needKey(keyId)
      onProgress(0.5)
      const content = keyId === null ? text : seal(text, path, keyId)
      return op(`copy ${path}`, () => {
        const d = at('mine')
        if (d.items.has(pathKey(path)) || d.items.has(pathKey(path + '.parziale'))) fail('FAILED')
        put(d, path, content)
        return file(d, path, text, keyId ?? undefined)
      }, () => put(at('mine'), path + '.parziale', content.slice(0, content.length / 2)))
    },
    copyOut: async (where, wanted, fileName, onProgress) => {
      cancelled = false
      await fake.during?.(fileName, wanted.path)
      if (cancelled) fail('CANCELLED')
      const d = at(where)
      if (fake.app.has(fileName)) return
      const item = d.items.get(pathKey(wanted.path)) ?? fail('NOT_FOUND')
      if (wanted.keyId) needKey(wanted.keyId)
      onProgress(0.5)
      const plain = wanted.keyId ? unseal(item.text, wanted.path, wanted.keyId) : item.text
      if (plain === null || 'sha:' + plain !== wanted.sha256) fail('DAMAGED')
      op(`out ${fileName}`, () => void fake.app.set(fileName, plain as string))
    },
    rename: async (from, to) =>
      op(`rename ${from} → ${to}`, () => {
        const { items } = at('mine')
        const item = items.get(pathKey(from)) ?? fail('NOT_FOUND')
        if (pathKey(from) !== pathKey(to) && items.has(pathKey(to))) fail('FAILED')
        items.delete(pathKey(from))
        items.set(pathKey(to), { ...item, path: to })
        return to
      }),
    remove: async wanted =>
      op(`remove ${wanted.path}`, () => {
        const { items } = at('mine')
        const item = items.get(pathKey(wanted.path))
        if (!item) return true
        const same = bytesOf(item.text) === wanted.size && (item.modified === wanted.modified || wanted.keyId !== undefined || 'sha:' + item.text === wanted.sha256)
        if (same) items.delete(pathKey(wanted.path))
        return same
      }),
    cancel: async () => void (cancelled = true),
    freeSpace: async () => ({ ...fake.free }),
    newKey: async password => {
      const lock = lockOf(crypto.randomUUID(), password)
      open.add(lock.keyId)
      return lock
    },
    hasKey: async keyId => open.has(keyId) || fake.keptKey === keyId,
    changePassword: async (keyId, password) => {
      needKey(keyId)
      return lockOf(keyId, password)
    },
    unlock: async (lock, password) => {
      if (decode(lock.key) !== password) fail('WRONG_PASSWORD')
      open.add(lock.keyId)
    },
    keepKey: async keyId => {
      needKey(keyId)
      fake.keptKey = keyId
    },
    keepAwake: async on => void (fake.awake = on),
  }

  return Object.assign(fake, {
    folder,
    /** Da adesso, alla n-esima operazione si spegne tutto: prima di farla, a metà o appena fatta. */
    die(n: number, when: 'before' | 'during' | 'after') {
      fake.ops = 0
      death = { at: n, when }
    },
    /** L'app si riapre: la cartella risponde di nuovo, e in memoria non c'è più nessuna chiave. */
    revive() {
      dead = false
      death = null
      fake.ops = 0
      open = new Set()
      fake.log.length = 0
    },
    /** Il telefono perde la chiave. */
    loseKey() {
      open = new Set()
      fake.keptKey = null
    },
    /** I percorsi che ci sono, in ordine. */
    paths: (d: Disk | null = fake.mineDisk) => [...(d?.items.values() ?? [])].map(i => i.path).sort(),
    read: (path: string, d: Disk | null = fake.mineDisk) => d?.items.get(pathKey(path))?.text ?? null,
    /** Qualcuno scrive un file nella cartella, da fuori. */
    write: (path: string, text: string, d: Disk | null = fake.mineDisk) => void put(d!, path, text),
    drop: (path: string, d: Disk | null = fake.mineDisk) => void d!.items.delete(pathKey(path)),
  })
}

export type FakeFolder = ReturnType<typeof fakeFolder>

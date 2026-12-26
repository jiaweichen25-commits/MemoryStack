/**
 * La cartella di backup vista dall'app (src/platform/backupFolder.ts): i codici d'errore del plugin, l'avanzamento, e nel browser niente.
 * Che Android faccia davvero quello che chiediamo si prova sull'emulatore (docs/superpowers/handoff-2026-12-26-backup-file.md).
 */
import config from '../../capacitor.config'
import { backupFolder, FolderError } from '../../src/platform/backupFolder'

const env = vi.hoisted(() => ({
  native: true,
  plugin: {} as Record<string, ReturnType<typeof vi.fn>>,
  listeners: [] as ((e: unknown) => void)[],
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => env.native },
  registerPlugin: () => env.plugin,
}))

const lock = { keyId: 'k', kdf: 'PBKDF2-HMAC-SHA256', rounds: 600_000, salt: 's', iv: 'i', key: 'c' } as const
const file = { path: 'Leggere/a.pdf', size: 3, modified: 5, sha256: 'x' }
const fails = (code?: string) => vi.fn(async () => Promise.reject(Object.assign(new Error('no'), { code })))

beforeEach(() => {
  env.native = true
  env.listeners = []
  for (const key of Object.keys(env.plugin)) delete env.plugin[key]
  env.plugin.addListener = vi.fn(async (_: string, cb: (e: unknown) => void) => {
    env.listeners.push(cb)
    return { remove: async () => void (env.listeners = env.listeners.filter(x => x !== cb)) }
  })
})

test.each(['MISSING', 'DENIED', 'NO_SPACE', 'CANCELLED', 'NOT_FOUND', 'DAMAGED', 'WRONG_PASSWORD', 'NO_KEY', 'FAILED'])('%s arriva con il suo codice', async code => {
  env.plugin.list = fails(code)
  const error = await backupFolder.list('mine').catch(e => e)
  expect(error).toBeInstanceOf(FolderError)
  expect(error.code).toBe(code)
})

test('un codice sconosciuto, o nessuno, vale FAILED', async () => {
  env.plugin.list = fails('ALTRO')
  await expect(backupFolder.list('mine')).rejects.toMatchObject({ code: 'FAILED' })
  env.plugin.list = fails()
  await expect(backupFolder.list('mine')).rejects.toMatchObject({ code: 'FAILED' })
})

test('l\'avanzamento arriva solo per il suo percorso, e poi non si ascolta più', async () => {
  const seen: number[] = []
  env.plugin.copyIn = vi.fn(async () => {
    env.listeners.forEach(cb => cb({ path: 'Leggere/altro.pdf', fraction: 0.9 }))
    env.listeners.forEach(cb => cb({ path: 'Leggere/a.pdf', fraction: 0.4 }))
    return file
  })
  expect(await backupFolder.copyIn('id.pdf', 'Leggere/a.pdf', null, f => seen.push(f))).toEqual(file)
  expect(env.plugin.copyIn).toHaveBeenCalledWith({ fileName: 'id.pdf', path: 'Leggere/a.pdf' })
  expect(seen).toEqual([0.4])
  expect(env.listeners).toEqual([])
  env.plugin.copyOut = fails('DAMAGED')
  await expect(backupFolder.copyOut('picked', file, 'id.pdf', () => {})).rejects.toMatchObject({ code: 'DAMAGED' })
  expect(env.plugin.copyOut).toHaveBeenCalledWith({ where: 'picked', file, fileName: 'id.pdf' })
  expect(env.listeners).toEqual([])
})

test('le risposte del plugin escono già aperte', async () => {
  env.plugin.pick = vi.fn(async () => ({}))
  expect(await backupFolder.pick()).toBeNull()
  const place = { name: 'Documents', onPhone: true, inside: true }
  env.plugin.pick = vi.fn(async () => ({ place }))
  expect(await backupFolder.pick()).toEqual(place)
  env.plugin.mine = vi.fn(async () => ({ place, state: 'missing' }))
  expect(await backupFolder.mine()).toEqual({ place, state: 'missing' })
  env.plugin.mine = vi.fn(async () => ({}))
  expect(await backupFolder.mine()).toBeNull()
  env.plugin.readText = vi.fn(async () => ({}))
  expect(await backupFolder.readText('mine', 'SessionTracker.json')).toBeNull()
  env.plugin.readText = vi.fn(async () => ({ text: '' }))
  expect(await backupFolder.readText('mine', 'SessionTracker.json')).toBe('')
  env.plugin.freeSpace = vi.fn(async () => ({ phone: 7 }))
  expect(await backupFolder.freeSpace()).toEqual({ folder: null, phone: 7 })
  env.plugin.remove = vi.fn(async () => ({ removed: false }))
  expect(await backupFolder.remove(file)).toBe(false)
  env.plugin.newKey = vi.fn(async () => lock)
  expect(await backupFolder.newKey('cavallo blu')).toEqual(lock)
})

test('nel browser la cartella non c\'è', async () => {
  expect(backupFolder.available()).toBe(true)
  env.native = false
  expect(backupFolder.available()).toBe(false)
  expect(await backupFolder.mine()).toBeNull()
})

test('Capacitor non scrive nel log quello che passa ai plugin: ci sarebbe la password', () => {
  expect(config.loggingBehavior).toBe('none')
})

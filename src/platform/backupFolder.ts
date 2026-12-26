/**
 * La cartella di backup, fuori dall'app (spec Backup §9): operazioni piccole, una alla volta, su percorsi come «Leggere/Reti.pdf». Quali fare e in
 * che ordine lo decidono ui/folderUpdate.ts e folderRestore.ts. Password e chiavi restano in Java: da qui passa solo la password appena scritta.
 * Nel browser la cartella non c'è: `available` è falso.
 */
import { Capacitor } from '@capacitor/core'
import type { FolderFile, Listed, Lock } from '../core/folderPlan'
import { backupFolderPlugin as plugin, type Place, type Where } from './backupFolderPlugin'

export type { Place, Where } from './backupFolderPlugin'

const CODES = ['MISSING', 'DENIED', 'NO_SPACE', 'CANCELLED', 'NOT_FOUND', 'DAMAGED', 'WRONG_PASSWORD', 'NO_KEY', 'FAILED'] as const
export type FolderErrorCode = (typeof CODES)[number]

/**
 * Perché un'operazione non è riuscita. MISSING: la cartella non si trova; DENIED: l'app non può più usarla; NOT_FOUND: manca quel file;
 * DAMAGED: il file non è quello che era stato scritto; NO_KEY: sul telefono non c'è la chiave dei riservati.
 */
export class FolderError extends Error {
  constructor(public readonly code: FolderErrorCode) {
    super(code)
    this.name = 'FolderError'
  }
}

/** Aspetta il plugin e traduce i suoi errori. */
async function ask<T>(answer: Promise<T>): Promise<T> {
  try {
    return await answer
  } catch (err) {
    const code = (err as { code?: string } | null)?.code
    throw new FolderError(CODES.find(c => c === code) ?? 'FAILED')
  }
}

/** Una copia, raccontata: `onProgress` riceve la parte fatta, da 0 a 1. */
async function told<T>(path: string, onProgress: (fraction: number) => void, copy: () => Promise<T>): Promise<T> {
  const listening = await plugin().addListener('progress', e => {
    if (e.path === path) onProgress(e.fraction)
  })
  try {
    return await ask(copy())
  } finally {
    await listening.remove()
  }
}

export const backupFolder = {
  available: (): boolean => Capacitor.isNativePlatform(),

  /** Apre il selettore delle cartelle; null se l'utente annulla. Quella scelta è 'picked' finché non la si adotta. */
  pick: async (): Promise<Place | null> => (await ask(plugin().pick())).place ?? null,

  /** Fa di 'picked' la cartella dell'app: il permesso resta anche dopo un riavvio, SessionTracker/ si crea se manca, e quella di prima si lascia. */
  adopt: (): Promise<void> => ask(plugin().adopt()),

  /** La cartella dell'app e come sta adesso; null se non ce n'è una. */
  async mine(): Promise<{ place: Place; state: 'ok' | 'missing' | 'denied' } | null> {
    if (!Capacitor.isNativePlatform()) return null
    const { place, state } = await ask(plugin().mine())
    return place && state ? { place, state } : null
  },

  /** Tutto quello che c'è: i file della cartella e quelli delle sue sottocartelle. */
  list: async (where: Where): Promise<Listed[]> => (await ask(plugin().list({ where }))).files,

  /** Un file di testo; null se non c'è. */
  readText: async (where: Where, path: string): Promise<string | null> => (await ask(plugin().readText({ where, path }))).text ?? null,

  /** Crea o riscrive un file di testo, e torna quando è davvero sul disco. */
  writeText: (path: string, text: string): Promise<void> => ask(plugin().writeText({ path, text })),

  /** Toglie un file dell'app che sta nella cartella, non in una sottocartella: serve per cambiare indice. Se non c'è va bene. */
  discard: (path: string): Promise<void> => ask(plugin().discard({ path })),

  /** Scrive un testo cifrato in un file nuovo. */
  sealText: (path: string, text: string, keyId: string): Promise<FolderFile> => ask(plugin().sealText({ path, text, keyId })),

  /** Legge un testo cifrato. */
  openText: async (where: Where, path: string, keyId: string): Promise<string> => (await ask(plugin().openText({ where, path, keyId }))).text,

  /** Copia un file dell'app nella cartella, cifrato se c'è una chiave: prima come `path`.parziale, e con il suo nome solo quando è intero sul disco. */
  copyIn: (fileName: string, path: string, keyId: string | null, onProgress: (fraction: number) => void): Promise<FolderFile> =>
    told(path, onProgress, () => plugin().copyIn({ fileName, path, ...(keyId !== null && { keyId }) })),

  /** Rimette un file nell'app, dopo averne controllato l'impronta. Se nell'app c'è già non lo tocca. */
  copyOut: (where: Where, file: FolderFile, fileName: string, onProgress: (fraction: number) => void): Promise<void> =>
    told(file.path, onProgress, () => plugin().copyOut({ where, file, fileName })),

  /** Rinomina un file, e dice il percorso che ha davvero. */
  rename: async (from: string, to: string): Promise<string> => (await ask(plugin().rename({ from, to }))).path,

  /** Toglie un file, se è ancora quello che l'app aveva scritto; altrimenti lo lascia e risponde falso. Uno già sparito vale come tolto. */
  remove: async (file: FolderFile): Promise<boolean> => (await ask(plugin().remove({ file }))).removed,

  /** Ferma la copia in corso, che fallisce con CANCELLED. */
  cancel: (): Promise<void> => ask(plugin().cancel()),

  /** I byte liberi dove sta la cartella (null se non si sa) e sul telefono. */
  async freeSpace(): Promise<{ folder: number | null; phone: number }> {
    const { folder, phone } = await ask(plugin().freeSpace())
    return { folder: folder ?? null, phone }
  },

  /** Crea la chiave dei riservati, chiusa da una password. Resta in memoria: la tiene il telefono solo dopo keepKey. */
  newKey: (password: string): Promise<Lock> => ask(plugin().newKey({ password })),

  /** Vero se questa chiave è in memoria o sul telefono. */
  hasKey: async (keyId: string): Promise<boolean> => (await ask(plugin().hasKey({ keyId }))).has,

  /** La stessa chiave, chiusa da un'altra password. */
  changePassword: (keyId: string, password: string): Promise<Lock> => ask(plugin().changePassword({ keyId, password })),

  /** Apre una chiave con la sua password e la tiene in memoria; WRONG_PASSWORD se non è quella. */
  unlock: (lock: Lock, password: string): Promise<void> => ask(plugin().unlock({ lock, password })),

  /** Tiene sul telefono una chiave che è in memoria, chiusa dal Keystore. Ce ne sta una sola. */
  keepKey: (keyId: string): Promise<void> => ask(plugin().keepKey({ keyId })),

  /** Lo schermo non si spegne da solo. */
  keepAwake: (on: boolean): Promise<void> => ask(plugin().keepAwake({ on })),
}

export type BackupFolder = typeof backupFolder

/**
 * Il plugin Java "BackupFolder" (android/.../BackupFolderPlugin.java) visto da TypeScript: i comandi, l'evento e le risposte.
 * Lo usa solo backupFolder.ts, e solo su Android.
 */
import { type PluginListenerHandle, registerPlugin } from '@capacitor/core'
import type { FolderFile, Listed, Lock } from '../core/folderPlan'

/** 'mine': la cartella dell'app; 'picked': quella appena scelta, che non lo è ancora. */
export type Where = 'mine' | 'picked'

/** Dov'è il backup. `inside`: la cartella SessionTracker sta dentro `name`; altrimenti è proprio `name`. */
export interface Place {
  name: string
  /** Nella memoria del telefono, e quindi persa con lui. */
  onPhone: boolean
  inside: boolean
}

export interface BackupFolderPlugin {
  pick(): Promise<{ place?: Place }>
  adopt(): Promise<void>
  mine(): Promise<{ place?: Place; state?: 'ok' | 'missing' | 'denied' }>
  list(o: { where: Where }): Promise<{ files: Listed[] }>
  readText(o: { where: Where; path: string }): Promise<{ text?: string }>
  writeText(o: { path: string; text: string }): Promise<void>
  discard(o: { path: string }): Promise<void>
  sealText(o: { path: string; text: string; keyId: string }): Promise<FolderFile>
  openText(o: { where: Where; path: string; keyId: string }): Promise<{ text: string }>
  copyIn(o: { fileName: string; path: string; keyId?: string }): Promise<FolderFile>
  copyOut(o: { where: Where; file: FolderFile; fileName: string }): Promise<void>
  rename(o: { from: string; to: string }): Promise<{ path: string }>
  remove(o: { file: FolderFile }): Promise<{ removed: boolean }>
  cancel(): Promise<void>
  freeSpace(): Promise<{ folder?: number; phone: number }>
  newKey(o: { password: string }): Promise<Lock>
  hasKey(o: { keyId: string }): Promise<{ has: boolean }>
  changePassword(o: { keyId: string; password: string }): Promise<Lock>
  unlock(o: { lock: Lock; password: string }): Promise<void>
  keepKey(o: { keyId: string }): Promise<void>
  keepAwake(o: { on: boolean }): Promise<void>
  addListener(event: 'progress', cb: (e: { path: string; fraction: number }) => void): Promise<PluginListenerHandle>
}

/** Si crea al primo uso, come gli altri plugin: i test che fingono @capacitor/core senza registerPlugin importano l'app. */
let created: BackupFolderPlugin | undefined
export const backupFolderPlugin = (): BackupFolderPlugin => (created ??= registerPlugin<BackupFolderPlugin>('BackupFolder'))

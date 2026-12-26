/**
 * Il pannello del ripristino, uno solo per tutta l'app: `ask` mostra cosa farebbe e torna la scelta, o null se si rinuncia.
 * Lo usa ui/folderBackup.ts; App.vue monta RestoreSheet.vue con la richiesta e gli passa la risposta. Chiuderlo in qualunque altro modo vale come «Annulla».
 */
import { shallowRef, watch } from 'vue'
import type { Take } from '../core/restore'
import type { RestorePlan } from './folderRestore'
import { useLayers } from './layers'

export interface RestoreOffer {
  /** Di quando è il backup. */
  at: number
  plan: RestorePlan
  /** Ci sono dei riservati e sul telefono non c'è la chiave: serve la password. */
  locked: boolean
  /** Prova la password: il riepilogo con dentro anche i riservati, o null se non è quella. */
  unlock: (password: string) => Promise<RestorePlan | null>
}
/** `sealed`: anche i riservati. */
export type RestoreAnswer = { take: Take; sealed: boolean }

const layers = useLayers()
const request = shallowRef<(RestoreOffer & { id: number; resolve: (a: RestoreAnswer | null) => void }) | null>(null)
let waiting = false
let nextId = 1

function answer(value: RestoreAnswer | null): void {
  if (!waiting) return
  waiting = false
  request.value?.resolve(value)
  layers.closeFrom('restoreSheet')
}

watch(
  () => layers.isOpen('restoreSheet'),
  open => {
    if (!open) answer(null)
  },
)

export function useRestoreSheet() {
  return {
    /** La legge App.vue. */
    request: request as Readonly<typeof request>,
    answer,
    ask(offer: RestoreOffer): Promise<RestoreAnswer | null> {
      answer(null)
      return new Promise(resolve => {
        request.value = { ...offer, id: nextId++, resolve }
        waiting = true
        layers.open('restoreSheet')
      })
    },
  }
}

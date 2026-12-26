/**
 * Un lavoro lungo alla volta: import di file, import dei dati (JSON), backup e ripristino toccano gli stessi file e le stesse schede,
 * quindi si escludono (spec Backup §7.5 e §7.9). Chi vuole cominciare chiede il posto con claim(); se è occupato, text() dice da cosa.
 * Lo usano ui/mediaImport.ts, le schermate con il «+», Impostazioni e il backup nella cartella.
 */
import { readonly, shallowRef } from 'vue'

export type Work = 'import' | 'json' | 'backup' | 'restore'

const TEXTS: Record<Work, string> = {
  import: "Un'importazione è già in corso.",
  json: "C'è un'importazione di dati in corso.",
  backup: "C'è un backup in corso.",
  restore: "C'è un ripristino in corso.",
}

/** Il lavoro in corso, uno per tutta l'app; null se non ce n'è. */
const work = shallowRef<Work | null>(null)

/** Prende il posto e restituisce la funzione che lo libera; null se c'è già un lavoro. Liberarlo più volte non fa danni. */
function claim(kind: Work): (() => void) | null {
  if (work.value !== null) return null
  work.value = kind
  let mine = true
  return () => {
    if (mine) work.value = null
    mine = false
  }
}

/** Perché non si può cominciare adesso; '' se si può. */
const text = (): string => (work.value === null ? '' : TEXTS[work.value])

export const useBusy = () => ({ work: readonly(work), claim, text })

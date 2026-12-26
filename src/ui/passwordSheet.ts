/**
 * Il pannello della password dei riservati, uno solo per tutta l'app: `create` ne fa scrivere una nuova due volte, `enter` chiede quella di prima.
 * Lo usa ui/folderBackup.ts; App.vue monta PasswordSheet.vue con la richiesta e gli passa la risposta. Chiuderlo in qualunque altro modo vale come «Annulla».
 */
import { readonly, shallowRef, watch } from 'vue'
import { useLayers } from './layers'

interface Request {
  id: number
  /** 'create': la prima; 'change': una al posto di quella di prima; 'enter': quella di prima. */
  mode: 'create' | 'change' | 'enter'
  /** Solo per 'enter': prova la password, e dice se è quella giusta. */
  check: (password: string) => Promise<boolean>
  /** La password nuova; per 'enter' 'ok' o 'forgot'; null se si rinuncia. */
  resolve: (answer: string | null) => void
}

const layers = useLayers()
const request = shallowRef<Request | null>(null)
let waiting = false
let nextId = 1

function answer(value: string | null): void {
  if (!waiting) return
  waiting = false
  request.value?.resolve(value)
  layers.closeFrom('passwordSheet')
}

/* Indietro, il velo, un'altra voce del menù. */
watch(
  () => layers.isOpen('passwordSheet'),
  open => {
    if (!open) answer(null)
  },
)

function open(mode: Request['mode'], check: Request['check'] = async () => true): Promise<string | null> {
  answer(null)
  return new Promise(resolve => {
    // La richiesta resta anche dopo la risposta, così il pannello può scendere con la sua animazione.
    request.value = { id: nextId++, mode, check, resolve }
    waiting = true
    layers.open('passwordSheet')
  })
}

export function usePasswordSheet() {
  return {
    /** La legge App.vue. */
    request: readonly(request),
    answer,
    create: (change: boolean): Promise<string | null> => open(change ? 'change' : 'create'),
    /** 'ok' quando `check` ha detto di sì; 'forgot' se non la si ricorda; null se si rinuncia. */
    enter: (check: Request['check']) => open('enter', check) as Promise<'ok' | 'forgot' | null>,
  }
}

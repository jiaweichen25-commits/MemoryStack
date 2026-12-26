<!--
  Il pannello della password dei riservati (spec Backup §7.4): una nuova, scritta due volte, oppure quella di prima se il telefono ha perso la chiave.
  Lo apre ui/passwordSheet.ts e lo monta App.vue. Mentre è aperto lo schermo è protetto, e dopo un minuto fuori dall'app si chiude.
-->
<script setup lang="ts">
import { computed, shallowRef, useId, watch } from 'vue'
import { useRelock, useSecureScreen } from '../reserved'
import BottomSheet from './BottomSheet.vue'
import PasswordField from './PasswordField.vue'

const MIN = 8

/** `mode` e `check`: vedi ui/passwordSheet.ts. `answer`: la password nuova, 'ok', 'forgot', o null se si rinuncia. */
const { mode, check, open } = defineProps<{ mode: 'create' | 'change' | 'enter'; check: (password: string) => Promise<boolean>; open: boolean }>()
const emit = defineEmits<{ answer: [value: string | null] }>()

const headingId = useId()
const helpId = useId()
const first = shallowRef('')
const second = shallowRef('')
const wrong = shallowRef(false)
/** Vero mentre si prova la password: ci vuole circa un secondo. */
const trying = shallowRef(false)

const heading = computed(() => ({ create: 'Password per i riservati', change: 'Nuova password', enter: 'Password dei riservati' })[mode])
const differ = computed(() => mode !== 'enter' && first.value.length >= MIN && second.value !== '' && first.value !== second.value)
const help = computed(() => {
  if (mode === 'enter') return wrong.value ? 'Password sbagliata.' : ''
  return first.value.length < MIN ? 'Almeno 8 caratteri' : differ.value ? 'Le due password sono diverse' : ''
})
const ready = computed(() => (mode === 'enter' ? first.value !== '' && !trying.value : first.value.length >= MIN && first.value === second.value))
watch(first, () => (wrong.value = false))
// Il pannello resta montato mentre scende, e anche dopo: la password no.
watch(
  () => open,
  isOpen => {
    if (!isOpen) first.value = second.value = ''
  },
)

useSecureScreen(() => open)
useRelock(() => open, () => emit('answer', null))

async function confirm(): Promise<void> {
  if (!ready.value) return
  if (mode !== 'enter') return emit('answer', first.value)
  trying.value = true
  try {
    if (await check(first.value)) emit('answer', 'ok')
    else wrong.value = true
  } catch (err) {
    console.error(err)
    emit('answer', null)
  } finally {
    trying.value = false
  }
}
</script>

<template>
  <BottomSheet :open="open" :labelledby="headingId">
    <h2 :id="headingId">{{ heading }}</h2>
    <p class="sheet-text">{{ mode === 'enter' ? 'Questo telefono non ha più la chiave dei riservati: scrivi la password scelta per il backup.' : 'Nella cartella, i contenuti riservati si aprono solo con questa password.' }}</p>
    <form @submit.prevent="confirm">
      <PasswordField v-model="first" label="Password" :help-id="helpId" />
      <PasswordField v-if="mode !== 'enter'" v-model="second" label="Ripeti la password" :help-id="helpId" />
      <p :id="helpId" class="field-help" :class="{ hint: !wrong && !differ }" role="status">{{ help }}</p>
      <button v-if="mode === 'enter'" type="button" class="btn text wide" @click="emit('answer', 'forgot')">Non la ricordo</button>
      <p v-else class="warnbox"><span class="ms" aria-hidden="true">warning</span><span>Se la perdi, nessuno può recuperarla: scrivila in un posto sicuro.</span></p>
      <div class="sheet-foot">
        <button type="button" class="btn text" @click="emit('answer', null)">Annulla</button>
        <button type="submit" class="btn filled" :disabled="!ready" @click.prevent="confirm">{{ mode === 'enter' ? 'Continua' : 'Salva' }}</button>
      </div>
    </form>
  </BottomSheet>
</template>

<style scoped>
.warnbox{display:flex;gap:12px;margin:0 8px 16px;padding:12px 16px;border-radius:12px;background:var(--surface-c-high);font:400 14px/20px Roboto}
.warnbox .ms{color:var(--warn)}
</style>

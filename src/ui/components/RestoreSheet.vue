<!--
  Il pannello del ripristino (spec Backup §7.8): di quando è il backup, cosa manca all'app, cosa è diverso e chi vince, e la password dei
  riservati se il telefono non ha la chiave. Lo apre ui/restoreSheet.ts e lo monta App.vue. Schermo protetto e regola del minuto, come per la password.
-->
<script setup lang="ts">
import { computed, shallowRef, useId, watch } from 'vue'
import { fullDate } from '../../core/dates'
import type { Take } from '../../core/restore'
import { differTitle, missingText, namesText } from '../../core/restoreText'
import type { RestorePlan } from '../folderRestore'
import { useRelock, useSecureScreen } from '../reserved'
import type { RestoreAnswer, RestoreLook } from '../restoreSheet'
import BottomSheet from './BottomSheet.vue'
import PasswordField from './PasswordField.vue'

/** Vedi RestoreOffer in ui/restoreSheet.ts. */
const { at, plan, damaged, locked, unlock, open } = defineProps<{
  at: number
  plan: RestorePlan
  damaged: boolean
  locked: boolean
  unlock: (password: string) => Promise<RestoreLook | null>
  open: boolean
}>()
const emit = defineEmits<{ answer: [value: RestoreAnswer | null] }>()

const headingId = useId()
const differId = useId()
const helpId = useId()
const take = shallowRef<Take>('app')
const password = shallowRef('')
const wrong = shallowRef(false)
const trying = shallowRef(false)
/** Il riepilogo dopo la password giusta: con i riservati, se si leggono. */
const whole = shallowRef<RestoreLook | null>(null)
const now = computed(() => whole.value?.plan ?? plan)
const ruined = computed(() => whole.value?.damaged ?? damaged)
const needsPassword = computed(() => locked && whole.value === null)
watch(password, () => (wrong.value = false))
watch(
  () => open,
  isOpen => {
    if (!isOpen) password.value = ''
  },
)

useSecureScreen(() => open)
useRelock(() => open, () => emit('answer', null))

async function go(): Promise<void> {
  if (trying.value || (needsPassword.value && password.value === '')) return
  if (needsPassword.value) {
    trying.value = true
    try {
      const next = await unlock(password.value)
      if (!next) {
        wrong.value = true
        return
      }
      // Le cose diverse che prima non si potevano sapere si fanno vedere, prima di scegliere per loro.
      const news = next.damaged || next.plan.differ.length > plan.differ.length
      whole.value = next
      if (news) return
    } catch (err) {
      console.error(err)
      emit('answer', null)
      return
    } finally {
      trying.value = false
    }
  }
  emit('answer', { take: take.value, sealed: !ruined.value })
}
</script>

<template>
  <BottomSheet :open="open" :labelledby="headingId">
    <h2 :id="headingId">Backup del {{ fullDate(at) }}</h2>
    <p class="sheet-text">{{ missingText(now.missing, now.empty) }}</p>
    <p v-if="ruined" class="sheet-text" role="status">I riservati di questo backup sono rovinati: si può ripristinare solo il resto.</p>
    <form @submit.prevent="go">
      <template v-if="now.differ.length > 0">
        <div :id="differId" class="label">{{ differTitle(now.differ.length) }}</div>
        <p class="sheet-text names">{{ namesText(now.differ) }}</p>
        <div role="radiogroup" :aria-labelledby="differId">
          <label class="radio"><input v-model="take" type="radio" value="app" />Tieni quelli dell'app</label>
          <label class="radio"><input v-model="take" type="radio" value="backup" />Metti quelli del backup</label>
        </div>
      </template>
      <template v-if="needsPassword">
        <PasswordField v-model="password" class="first" label="Password dei riservati" :help-id="helpId" />
        <p :id="helpId" class="field-help" role="status">{{ wrong ? 'Password sbagliata. Non è cambiato niente.' : '' }}</p>
        <button type="button" class="btn text wide" @click="emit('answer', { take, sealed: false })">Ripristina senza i riservati</button>
      </template>
      <div class="sheet-foot">
        <button type="button" class="btn text" @click="emit('answer', null)">Annulla</button>
        <button type="submit" class="btn filled" :disabled="trying || (needsPassword && password === '')" @click.prevent="go">Ripristina</button>
      </div>
    </form>
  </BottomSheet>
</template>

<style scoped>
.names{margin-top:0;margin-bottom:8px;overflow-wrap:anywhere}
.radio{padding:0 8px}
.first{margin-top:16px}
</style>

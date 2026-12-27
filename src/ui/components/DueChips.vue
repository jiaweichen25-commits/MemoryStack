<!--
  La scelta della scadenza nel pannello della task: "Oggi", "Domani", il prossimo lunedì, o una data dal selettore.
  La usa TaskSheet, con v-model sulla scadenza; per scegliere una data emette `pick` e TaskSheet apre DatePickerDialog.
-->
<script setup lang="ts">
import { computed } from 'vue'
import { addDays, type DateKey, nextMonday, shortDate } from '../../core/dates'

/**
 * La scadenza: oggi, domani, il prossimo lunedì, o una data dal selettore ("Entro 18 dic"). Un secondo tocco su un giorno
 * la toglie, se non è obbligatoria (`required`, per una periodica); il chip della data scelta invece riapre il selettore.
 * v-model: la scadenza o null; `today`: la data di oggi; `labelledby`: id dell'etichetta "Scadenza".
 * Emette `pick` quando serve il selettore di data.
 */
const model = defineModel<DateKey | null>({ required: true })
const { today, labelledby, required = false } = defineProps<{ today: DateKey; labelledby: string; required?: boolean }>()
const emit = defineEmits<{ pick: [] }>()

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const tomorrow = computed(() => addDays(today, 1))
/** I giorni con un chip: oggi, domani e il prossimo lunedì, che di domenica è già «Domani». */
const days = computed(() => {
  const monday = nextMonday(today)
  const list = [{ k: today, label: 'Oggi' }, { k: tomorrow.value, label: 'Domani' }]
  return monday === tomorrow.value ? list : [...list, { k: monday, label: capitalize(shortDate(monday, today)) }]
})
/** La scadenza quando non è uno di quei giorni: allora ha un chip suo, con la data. */
const custom = computed(() => (model.value && !days.value.some(d => d.k === model.value) ? model.value : null))
/** "Entro 18 dic", oppure "Scaduta …" se la data è già passata. */
const customLabel = computed(() => (custom.value ? `${custom.value < today ? 'Scaduta' : 'Entro'} ${shortDate(custom.value, today)}` : ''))

/** Sceglie la data del chip; se era già quella, la toglie, tranne quando ci vuole. */
function toggle(k: DateKey): void {
  model.value = model.value === k && !required ? null : k
}
</script>

<template>
  <div class="chips" role="group" :aria-labelledby="labelledby">
    <button v-for="d in days" :key="d.k" class="chip" :aria-pressed="model === d.k" @click="toggle(d.k)"><span class="ms chk" aria-hidden="true">check</span>{{ d.label }}</button>
    <button v-if="custom" class="chip" aria-pressed="true" @click="emit('pick')"><span class="ms chk" aria-hidden="true">check</span>{{ customLabel }}</button>
    <button v-else class="chip assist" @click="emit('pick')"><span class="ms" aria-hidden="true">calendar_month</span>Scegli data</button>
  </div>
</template>

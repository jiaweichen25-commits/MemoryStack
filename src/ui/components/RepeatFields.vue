<!--
  La ripetizione di una task periodica, nel pannello della task: ogni giorno, settimana, mese o anno, oppure «Ogni…» con un numero e
  un'unità; da quando si conta la volta dopo; e un esempio con le scelte del momento. La usa TaskSheet, sotto l'interruttore «Periodica».
-->
<script setup lang="ts">
import { shallowRef, useId } from 'vue'
import type { Repeat } from '../../core/model'
import type { RepeatChoice } from '../../core/repeat'

/** v-model: la ripetizione scelta; `example`: la frase che dice quando torna. */
const model = defineModel<RepeatChoice>({ required: true })
const { example } = defineProps<{ example: string }>()

const MIN = 2
const MAX = 99
const UNITS: Array<{ unit: Repeat['unit']; one: string; many: string }> = [
  { unit: 'day', one: 'Giorno', many: 'giorni' },
  { unit: 'week', one: 'Settimana', many: 'settimane' },
  { unit: 'month', one: 'Mese', many: 'mesi' },
  { unit: 'year', one: 'Anno', many: 'anni' },
]
const FROMS: Array<{ from: Repeat['from']; label: string }> = [
  { from: 'due', label: 'Dalla scadenza' },
  { from: 'done', label: 'Da quando la completo' },
]

const repeatId = useId()
const fromId = useId()
/** «Ogni…» è scelto: si vedono il numero e l'unità. */
const custom = shallowRef(model.value.every > 1)

const change = (fields: Partial<RepeatChoice>): void => {
  model.value = { ...model.value, ...fields }
}
function every(unit: Repeat['unit']): void {
  custom.value = false
  change({ every: 1, unit })
}
function chooseCustom(): void {
  custom.value = true
  change({ every: Math.max(MIN, model.value.every) })
}
</script>

<template>
  <div class="repeat-box">
    <div :id="repeatId" class="label">Ripetizione</div>
    <div class="chips" role="group" :aria-labelledby="repeatId">
      <button v-for="u in UNITS" :key="u.unit" class="chip" :aria-pressed="!custom && model.unit === u.unit" @click="every(u.unit)"><span class="ms chk" aria-hidden="true">check</span>{{ u.one }}</button>
      <button class="chip" :aria-pressed="custom" @click="chooseCustom"><span class="ms chk" aria-hidden="true">check</span>Ogni…</button>
    </div>
    <template v-if="custom">
      <div class="every">
        Ogni<button class="icon-btn" aria-label="Meno" :disabled="model.every <= MIN" @click="change({ every: model.every - 1 })"><span class="ms" aria-hidden="true">remove</span></button>
        <output>{{ model.every }}</output>
        <button class="icon-btn" aria-label="Più" :disabled="model.every >= MAX" @click="change({ every: model.every + 1 })"><span class="ms" aria-hidden="true">add</span></button>
      </div>
      <div class="chips" role="group" aria-label="Unità">
        <button v-for="u in UNITS" :key="u.unit" class="chip" :aria-pressed="model.unit === u.unit" @click="change({ unit: u.unit })"><span class="ms chk" aria-hidden="true">check</span>{{ u.many }}</button>
      </div>
    </template>
    <div :id="fromId" class="label">La volta dopo si conta</div>
    <div class="chips" role="group" :aria-labelledby="fromId">
      <button v-for="f in FROMS" :key="f.from" class="chip" :aria-pressed="model.from === f.from" @click="change({ from: f.from })"><span class="ms chk" aria-hidden="true">check</span>{{ f.label }}</button>
    </div>
    <p class="example">{{ example }}</p>
  </div>
</template>

<style scoped>
.repeat-box{margin:0 0 8px}
.repeat-box .chips{margin-bottom:16px}
.every{display:flex;align-items:center;gap:4px;margin:-4px 8px 12px;font:400 16px/24px Roboto}
.every output{min-width:32px;text-align:center;font-variant-numeric:tabular-nums}
.every .icon-btn .ms{font-size:20px}
</style>

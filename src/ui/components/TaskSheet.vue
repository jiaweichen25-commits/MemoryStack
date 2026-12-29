<!--
  Il pannello di una task: crearla o modificarla (titolo, categoria, scadenza, «Periodica», «Importante»), spostarla tra giornata e
  Più avanti, eliminarla. Aperto da una periodica o dalla sua volta in corso cambia tutte e due; una volta già fatta o tolta ha solo titolo
  e categoria. Accendere «Periodica» chiede il permesso delle notifiche; accendere «Importante» chiede il permesso delle notifiche e, la prima volta, propone di autorizzare «Non disturbare».
  Si apre da DayScreen e LaterScreen (useTaskSheet) e lo monta App.vue.
-->
<script setup lang="ts">
import { computed, nextTick, onMounted, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { type DateKey, dayTitle, lastDoneLabel, returnLabel } from '../../core/dates'
import type { Task, Undo } from '../../core/model'
import { currentDue, nextDue, type RepeatChoice, withDay } from '../../core/repeat'
import { dndAllowed, notificationsAllowed, openDndSettings, requestNotifications } from '../../platform/reminders'
import { useConfirm } from '../confirm'
import { useLayers } from '../layers'
import { reducedMotion } from '../motion'
import { useRepo } from '../repo'
import { useSnackbar } from '../snackbar'
import BottomSheet from './BottomSheet.vue'
import CategoryChips from './CategoryChips.vue'
import DatePickerDialog from './DatePickerDialog.vue'
import DueChips from './DueChips.vue'
import LaterIcon from './LaterIcon.vue'
import RepeatFields from './RepeatFields.vue'

/**
 * Task nuova o modifica, per un giorno o per "Più avanti". App.vue tiene montato il pannello mentre scende.
 * `mode`, `dest`, `date`, `taskId`: la richiesta di apertura (vedi SheetRequest in sheets.ts); `today`: la data di oggi;
 * `open`: pannello visibile. Emette `close` per chiedere ad App.vue di chiuderlo.
 */
const { mode, dest, date, taskId, today, open } = defineProps<{
  mode: 'new' | 'edit'
  dest: 'day' | 'later'
  date: DateKey
  taskId: string | null
  today: DateKey
  open: boolean
}>()
const emit = defineEmits<{ close: [] }>()

const repo = useRepo()
const layers = useLayers()
const snackbar = useSnackbar()
const headingId = useId()
const categoryLabelId = useId()
const dueLabelId = useId()

const title = shallowRef('')
const categoryId = shallowRef<string | null>(null)
const due = shallowRef<DateKey | null>(null)
/** «Importante»: la task ha un avviso il giorno prima della scadenza; una periodica, il giorno stesso anche con «Non disturbare». */
const important = shallowRef(false)
/** «Periodica»: la task si ripete come dice `repeat`. */
const periodic = shallowRef(false)
const repeat = shallowRef<RepeatChoice>({ every: 1, unit: 'month', from: 'due' })
/** Ciò che si sta modificando, se è una periodica o la sua volta in corso: la periodica, e se è già in Giornata. */
const series = shallowRef<{ periodic: Task; inDay: boolean } | null>(null)
/** Una volta già fatta o tolta di una periodica che c'è ancora: si cambiano solo titolo e categoria. */
const past = shallowRef(false)
/** La scadenza che si leggeva all'apertura: se alla fine è la stessa, l'utente non l'ha toccata (anche se intanto è passata la mezzanotte). */
let dueBefore: DateKey | null = null
/** Le notifiche dell'app sono spente: gli interruttori restano accesi, ma l'avviso non arriverebbe. */
const notificationsOff = shallowRef(false)
const confirm = useConfirm()
const titleInput = useTemplateRef<HTMLInputElement>('titleInput')

/** "Nuova task", "Nuova task per martedì 8", "Nuova task in Più avanti" o "Modifica task". */
const heading = computed(() => {
  if (mode === 'edit') return 'Modifica task'
  if (dest === 'later') return 'Nuova task in Più avanti'
  return date === today ? 'Nuova task' : `Nuova task per ${dayTitle(date).toLowerCase()}`
})
/** «Se la completi oggi, torna il 5 feb.», con le scelte del momento. */
const example = computed(() => {
  if (!due.value) return ''
  const p = series.value?.periodic
  const day = withDay(repeat.value, due.value, p?.repeat && dueBefore ? { repeat: p.repeat, due: dueBefore } : null)
  return `Se la completi oggi, torna ${returnLabel(nextDue(due.value, day, today), today)}.`
})
const canSave = computed(() => title.value.trim().length > 0)

/** Il selettore di data è il dialog di questo pannello solo mentre l'ha aperto lui (il livello 'dialog' serve anche alla conferma). */
const picking = shallowRef(false)
const pickerOpen = computed(() => picking.value && layers.isOpen('dialog'))
watch(pickerOpen, isOpen => {
  if (!isOpen) picking.value = false
})
/** Con sopra il selettore di data o il pannello della categoria, questo pannello non accetta input. */
const covered = computed(() => pickerOpen.value || layers.isOpen('categorySheet'))
function pickDate(): void {
  picking.value = true
  layers.open('dialog')
}

/* In modifica carica la task (se è sparita, il pannello si chiude); poi il fuoco va al titolo, quando il pannello è comparso. */
onMounted(async () => {
  if (mode === 'edit' && taskId) {
    const task = await repo.getTask(taskId)
    if (!task) {
      emit('close')
      return
    }
    const found = await repo.periodicFor(taskId)
    const shown = found.periodic ?? task
    past.value = found.past
    title.value = shown.title
    categoryId.value = shown.categoryId
    dueBefore = currentDue(shown, today)
    due.value = dueBefore
    important.value = shown.important
    if (found.periodic?.repeat) {
      repeat.value = found.periodic.repeat
      series.value = { periodic: found.periodic, inDay: found.turn !== null }
      periodic.value = true
    }
    if (shown.important || periodic.value) notificationsOff.value = !(await notificationsAllowed())
  }
  await nextTick()
  setTimeout(() => titleInput.value?.focus({ preventScroll: true }), reducedMotion() ? 0 : 120)
})

/** Il testo del dialog che propone di autorizzare «Non disturbare» (spec 1.1 §7.5). */
const DND_TEXT = "Per ricevere l'avviso anche con Non disturbare, autorizza MemoryStack nelle Impostazioni di Android."

/** Il permesso delle notifiche, chiesto se manca. */
async function askNotifications(): Promise<boolean> {
  const allowed = (await notificationsAllowed()) || (await requestNotifications())
  notificationsOff.value = !allowed
  return allowed
}

/** La scadenza l'ha messa l'interruttore, e nessuno l'ha più toccata. */
let duePutBySwitch = false
watch(due, () => (duePutBySwitch = false), { flush: 'sync' })

/** Accende o spegne «Periodica». Una periodica ha sempre una scadenza: se manca, diventa oggi; spegnendola, quella messa così si toglie. */
async function togglePeriodic(): Promise<void> {
  periodic.value = !periodic.value
  if (!periodic.value) {
    if (duePutBySwitch) due.value = null
    return
  }
  if (due.value === null) {
    due.value = today
    duePutBySwitch = true
  }
  await askNotifications()
}

/**
 * Accende o spegne «Importante». All'accensione: il permesso delle notifiche (chiesto se manca; se l'utente lo nega
 * l'interruttore resta acceso e compare «Notifiche spente»); poi, una volta sola e solo con le notifiche concesse,
 * il dialog che propone di autorizzare «Non disturbare», se non è già autorizzato.
 */
async function toggleImportant(): Promise<void> {
  important.value = !important.value
  if (!important.value) return
  if (!(await askNotifications()) || (await repo.getSetting('dndPromptShown', false)) || (await dndAllowed())) return
  // Segnato prima di chiedere: un secondo tocco mentre il dialog è aperto non lo ripropone.
  await repo.setSetting('dndPromptShown', true)
  if (await confirm.ask(DND_TEXT, 'Apri Impostazioni', 'Non ora')) await openDndSettings()
}

/**
 * Il pannello si chiude subito, poi si scrive; una task nuova va nel giorno del pannello o in Più avanti. Una periodica che per la nuova
 * scadenza esce dalla Giornata, o che non ci entra, lo dice nella snackbar.
 */
async function save(): Promise<void> {
  const t = title.value.trim()
  if (!t) return
  const data = { title: t, categoryId: categoryId.value, important: important.value }
  emit('close')
  if (mode === 'edit' && taskId) {
    const moved = await repo.updateTask(taskId, {
      ...data,
      ...(due.value !== dueBefore && { due: due.value }),
      ...(periodic.value ? { repeat: repeat.value } : series.value && { repeat: null }),
    })
    if (moved) snackbar.show(`In Più avanti: torna ${returnLabel(moved.next, today)}`, moved.undo)
  } else if (periodic.value && due.value) {
    const { undo } = await repo.addPeriodic({ ...data, due: due.value, repeat: repeat.value })
    if (dest === 'day' && due.value > today) snackbar.show(`In Più avanti: torna ${returnLabel(due.value, today)}`, undo)
  } else await repo.addTask({ ...data, due: due.value }, dest === 'later' ? 'later' : { day: date })
}

/** Azioni su una task esistente: ognuna chiude il pannello e offre Annulla. */
async function act(kind: 'later' | 'today' | 'delete'): Promise<void> {
  if (!taskId) return
  emit('close')
  const [text, undo]: [string, Undo | null] =
    kind === 'later'
      ? ['Spostata in Più avanti', await repo.moveToLater(taskId, date)]
      : kind === 'today'
        ? ['Portata in oggi', await repo.bringToday(taskId)]
        : ['Task eliminata', await repo.deleteTask(taskId, dest === 'later' ? null : date)]
  if (undo) snackbar.show(text, undo)
}

/** Le azioni di una periodica, da Più avanti o dalla sua volta in corso: ognuna chiude il pannello e offre Annulla. */
async function actPeriodic(kind: 'today' | 'skip' | 'later' | 'delete'): Promise<void> {
  const p = series.value?.periodic
  if (!p) return
  emit('close')
  if (kind === 'skip') {
    const skipped = await repo.skipPeriodic(p.id)
    if (skipped) snackbar.show(`Saltata. Torna ${returnLabel(skipped.next, today)}`, skipped.undo)
  } else if (kind === 'today') {
    const undo = await repo.bringToday(p.id)
    if (undo) snackbar.show('Portata in oggi', undo)
  } else if (kind === 'delete') snackbar.show('Periodica eliminata', await repo.deleteTask(p.id, null))
  else {
    const { turn } = await repo.periodicFor(p.id)
    if (turn) snackbar.show('Spostata in Più avanti', await repo.moveToLater(turn.id, today))
  }
}
</script>

<template>
  <BottomSheet :open="open" :covered="covered" :labelledby="headingId">
    <h2 :id="headingId" :class="{ 'with-last': series?.periodic.lastDone }">{{ heading }}</h2>
    <p v-if="series?.periodic.lastDone" class="last-done">Fatta l'ultima volta: {{ lastDoneLabel(series.periodic.lastDone, today) }}</p>
    <label class="field">
      <input ref="titleInput" v-model="title" placeholder=" " autocomplete="off" maxlength="120" @keydown.enter.prevent="save" /><span>Titolo</span>
    </label>
    <div :id="categoryLabelId" class="label">Categoria</div>
    <CategoryChips v-model="categoryId" kind="task" :labelledby="categoryLabelId" />
    <template v-if="!past">
      <div :id="dueLabelId" class="label">{{ periodic ? 'Prossima scadenza' : 'Scadenza' }}</div>
      <DueChips v-model="due" :today="today" :required="periodic" :labelledby="dueLabelId" @pick="pickDate" />
      <button class="switch-row" role="switch" :aria-checked="periodic" @click="togglePeriodic">
        Periodica<span class="switch" aria-hidden="true"><span class="thumb"></span></span>
      </button>
      <RepeatFields v-if="periodic" v-model="repeat" :example="example" />
      <button class="switch-row" role="switch" :aria-checked="important" @click="toggleImportant">
        Importante<span class="switch" aria-hidden="true"><span class="thumb"></span></span>
      </button>
    </template>
    <p v-else class="example">Fa parte di una periodica. Ripetizione e scadenza si cambiano da Più avanti.</p>
    <p v-if="!past && important && !due" class="field-help switch-help hint">Aggiungi una scadenza per ricevere l'avviso</p>
    <p v-if="!past && (important || periodic) && notificationsOff" class="field-help switch-help">Notifiche spente: attivale per ricevere l'avviso</p>
    <div v-if="series" class="sheet-acts">
      <button v-if="!series.inDay" class="act" @click="actPeriodic('today')"><span class="ms" aria-hidden="true">task_alt</span>Porta in oggi</button>
      <button v-else-if="series.periodic.due! <= today" class="act" @click="actPeriodic('skip')"><span class="ms" aria-hidden="true">keyboard_double_arrow_right</span>Salta questa volta</button>
      <button v-else class="act" @click="actPeriodic('later')"><LaterIcon />Rimanda a Più avanti</button>
      <button class="act danger" @click="actPeriodic('delete')"><span class="ms" aria-hidden="true">delete</span>Elimina la periodica</button>
    </div>
    <div v-else-if="mode === 'edit'" class="sheet-acts">
      <template v-if="past"></template>
      <button v-else-if="dest === 'later'" class="act" @click="act('today')"><span class="ms" aria-hidden="true">task_alt</span>Porta in oggi</button>
      <button v-else class="act" @click="act('later')"><LaterIcon />Rimanda a Più avanti</button>
      <button class="act danger" @click="act('delete')"><span class="ms" aria-hidden="true">delete</span>Elimina</button>
    </div>
    <div class="sheet-foot">
      <button class="btn text" @click="emit('close')">Annulla</button>
      <button class="btn filled" :disabled="!canSave" @click="save">Salva</button>
    </div>
  </BottomSheet>
  <DatePickerDialog v-model="due" :today="today" :open="pickerOpen" />
</template>

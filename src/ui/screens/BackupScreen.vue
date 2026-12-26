<!--
  Schermata Backup (spec Backup §7): la cartella fuori dall'app con una copia dei file. Quando è stata aggiornata, cosa manca, «Aggiorna backup»
  con l'avanzamento, e quello che è andato storto, che resta scritto. Si apre dal menù; il lavoro sta in ui/folderBackup.ts e continua anche uscendo.
-->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { backupLabel, type DateKey, fromKey } from '../../core/dates'
import { interruptedText, missedText, pendingText } from '../../core/folderPlan'
import { sizeLabel } from '../../core/video'
import { onAppVisible } from '../../platform/appLifecycle'
import { backupFolder } from '../../platform/backupFolder'
import TopBar from '../components/TopBar.vue'
import { useFolderBackup, useFolderStatus } from '../folderBackup'
import { useLayers } from '../layers'
import { useRepo } from '../repo'

/** `today`: la data di oggi, per «3 giorni fa». */
const { today } = defineProps<{ today: DateKey }>()

const repo = useRepo()
const layers = useLayers()
const { place, needsFolder, problem, job, refresh, choose, update, restore, restoreFrom, changePassword, cancel } = useFolderBackup()
const status = useFolderStatus(repo)

onMounted(() => void refresh())
// Tornando nell'app la cartella può essere stata spostata, o la chiavetta tolta.
onUnmounted(onAppVisible(() => void refresh()))

// Lo schermo non si spegne mentre si guarda un lavoro andare avanti.
const awake = (on: boolean): void => {
  if (backupFolder.available()) void backupFolder.keepAwake(on).catch(err => console.error(err))
}
watch(() => job.value !== null, awake, { immediate: true })
onUnmounted(() => awake(false))

const last = computed(() => (status.value ? backupLabel(status.value.last, fromKey(today)) : { text: '', stale: false }))

/** Cosa manca nella cartella. «Tutti i file» solo se è vero. */
const pending = computed(() => {
  if (!status.value) return ''
  const { counts, missed, last } = status.value
  const text = pendingText(counts)
  if (text) return counts.fresh > 0 ? `${text}, ${sizeLabel(counts.bytes, 'up')}` : text
  return last !== null && missed.length === 0 ? 'Tutti i file sono nella cartella.' : ''
})

/** Quello che non va, una riga per cosa. */
const troubles = computed(() => {
  const s = status.value
  return [
    problem.value,
    !needsFolder.value && s?.journal.interrupted && interruptedText(s.counts.fresh, s.last === null),
    !needsFolder.value && s && s.missed.length > 0 && missedText(s.missed),
  ].filter((t): t is string => !!t)
})

const where = computed(() => {
  if (!place.value) return ''
  const name = place.value.inside ? `SessionTracker, in ${place.value.name}` : place.value.name
  const files = Object.values(status.value?.journal.files ?? {})
  return files.length === 0 ? name : `${name} · ${files.length} file, ${sizeLabel(files.reduce((sum, f) => sum + f.size, 0), 'up')}`
})
</script>

<template>
  <section class="screen" aria-label="Backup">
    <TopBar title="Backup" nav="back" @nav="layers.close()" />
    <div class="content">
      <div v-if="place === null && !job" class="pane">
        <div class="empty">
          <span class="ms" aria-hidden="true">folder_copy</span>
          <h2>Una copia fuori dall'app</h2>
          <p>Scegli una cartella: dentro trovi i tuoi file, che si aprono anche senza SessionTracker.</p>
          <button class="btn filled" @click="choose(repo)">Scegli la cartella</button>
          <button class="btn text" @click="restoreFrom(repo)">Ripristina da un backup</button>
          <p v-if="problem" class="bad"><span class="ms" aria-hidden="true">error</span><span>{{ problem }}</span></p>
        </div>
      </div>
      <div v-else-if="job || (place && status !== undefined)" class="pane">
        <div v-if="job" class="card">
          <h2>{{ job.title }}</h2>
          <p class="now">{{ job.text }}</p>
          <div class="prog-bar"><i :style="{ width: `${job.fraction * 100}%` }"></i></div>
          <div class="card-foot"><span>{{ job.count }}</span><button class="btn text" @click="cancel()">Annulla</button></div>
        </div>
        <div v-else class="card">
          <h2 :class="{ stale: last.stale }">{{ last.text }}</h2>
          <p v-if="pending && !needsFolder">{{ pending }}</p>
          <p v-for="text in troubles" :key="text" class="bad"><span class="ms" aria-hidden="true">error</span><span>{{ text }}</span></p>
          <button v-if="needsFolder" class="btn filled" @click="choose(repo)">Scegli la cartella</button>
          <button v-else class="btn filled" @click="update(repo)">Aggiorna backup</button>
        </div>
        <template v-if="place">
        <button class="set-row" :disabled="job !== null" @click="choose(repo)">
          <span class="ms" aria-hidden="true">folder</span>
          <span class="set-text">Cartella<small>{{ where }}</small></span>
        </button>
        <button v-if="status?.journal.lock" class="set-row" :disabled="job !== null" @click="changePassword(repo)">
          <span class="ms" aria-hidden="true">key</span>
          <span class="set-text">Cambia password<small>Apre i contenuti riservati del backup</small></span>
        </button>
        <button class="set-row" :disabled="job !== null || needsFolder || status?.last == null" @click="restore(repo, 'mine')">
          <span class="ms" aria-hidden="true">settings_backup_restore</span>
          <span class="set-text">Ripristina<small>Rimette nell'app quello che manca</small></span>
        </button>
        <p v-if="place.onPhone" class="set-note">La cartella è su questo telefono: copiala ogni tanto sul computer. Se perdi il telefono, perdi anche lei.</p>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pane{padding-bottom:24px}
.empty{padding-top:88px}
.empty .btn{margin-top:16px}
.empty .btn+.btn{margin-top:0}
/* Il riquadro: quando, cosa manca, il pulsante; durante un lavoro, a che punto è */
.card{margin:0 16px 8px;padding:20px 16px 16px;border-radius:12px;background:var(--surface-c);font:400 14px/20px Roboto}
.card h2{margin:0;font:400 22px/28px Roboto}
.card h2.stale{color:var(--warn)}
.card>p{margin:4px 0 0;color:var(--on-surface-variant);overflow-wrap:anywhere}
.card>.btn{display:block;margin-top:16px}
.card .now{min-height:20px}
.bad{display:flex;gap:8px;color:var(--error);text-align:left}
.card .bad{margin-top:12px;color:var(--error)}
.bad .ms{flex:none;font-size:20px}
.bad span:last-child{min-width:0}
.prog-bar{height:4px;margin-top:16px;border-radius:2px;background:var(--surface-c-highest);overflow:hidden}
.prog-bar i{display:block;height:100%;width:0;background:var(--primary);transition:width .2s linear}
.card-foot{display:flex;align-items:center;justify-content:space-between;margin:8px -4px -8px 0;color:var(--on-surface-variant);font-variant-numeric:tabular-nums}
.set-row{min-height:72px}
</style>

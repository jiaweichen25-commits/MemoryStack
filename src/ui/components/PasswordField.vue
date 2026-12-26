<!--
  Un campo per la password, con l'occhio per vederla. Lo usano PasswordSheet e il pannello del ripristino.
  Il testo sta solo nel campo: chi monta il pannello lo svuota quando si chiude.
-->
<script setup lang="ts">
import { shallowRef } from 'vue'

/** `helpId`: l'id della riga che spiega il campo o dice cosa non va. */
defineProps<{ label: string; helpId?: string }>()
const password = defineModel<string>({ required: true })
const shown = shallowRef(false)
</script>

<template>
  <label class="field pw">
    <!-- new-password: nessuno propone una password salvata, che qui non ci può essere -->
    <input v-model="password" :type="shown ? 'text' : 'password'" placeholder=" " autocomplete="new-password" autocapitalize="off" spellcheck="false" :aria-describedby="helpId" />
    <span>{{ label }}</span>
    <button type="button" class="icon-btn" :aria-label="shown ? 'Nascondi la password' : 'Mostra la password'" @click.prevent="shown = !shown">
      <span class="ms" aria-hidden="true">{{ shown ? 'visibility_off' : 'visibility' }}</span>
    </button>
  </label>
</template>

<style scoped>
.pw input{padding-right:56px}
.pw .icon-btn{position:absolute;right:4px;top:4px}
</style>

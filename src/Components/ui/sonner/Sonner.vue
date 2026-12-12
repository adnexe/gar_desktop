<script lang="ts" setup>
import Icone from "@/Components/Icone.vue"
import type { ToasterProps } from "vue-sonner"
import { InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon, XIcon } from "@lucide/vue"
import { Toaster as Sonner } from "vue-sonner"
import { cn } from "@/lib/utils"

import 'vue-sonner/style.css';

const props = defineProps<ToasterProps>()
</script>

<template>
  <Sonner
    :class="cn('toaster group', props.class)"
    :style="{
      '--normal-bg': 'oklch(0.2 0 0)',
      '--normal-text': 'oklch(0.99 0 0)',
      '--normal-border': 'oklch(0.2 0 0)',
      '--border-radius': '999px',
    }"
    position="bottom-center"
    :duration="2800"
    v-bind="props"
  >
    <template #success-icon>
      <Icone nom="check_circle" :taille="20" />
    </template>
    <template #info-icon>
      <InfoIcon class="size-4" />
    </template>
    <template #warning-icon>
      <TriangleAlertIcon class="size-4" />
    </template>
    <template #error-icon>
      <OctagonXIcon class="size-4" />
    </template>
    <template #loading-icon>
      <div>
        <Loader2Icon class="size-4 animate-spin" />
      </div>
    </template>
    <template #close-icon>
      <XIcon class="size-4" />
    </template>
  </Sonner>
</template>

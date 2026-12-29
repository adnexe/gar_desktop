<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue';
import { TriangleAlert } from '@lucide/vue';
import { RouterLink } from 'vue-router';
import { useSynchroStore } from '@/Stores/synchro';

const synchro = useSynchroStore();
let minuterie: ReturnType<typeof setInterval> | null = null;

const depuisLibelle = computed(() =>
    synchro.depuis
        ? new Date(synchro.depuis).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
        : null,
);

onMounted(() => {
    void synchro.charger();
    minuterie = setInterval(() => void synchro.charger(), 30_000);
});

onUnmounted(() => {
    if (minuterie) clearInterval(minuterie);
});
</script>

<template>
    <!-- Impossible à rater, sur tous les écrans : une caisse laissée par oubli en
         mode test garde les vraies ventes sur place et l'admin ne les voit jamais. -->
    <div
        v-if="!synchro.active"
        role="alert"
        class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-red-700 bg-red-600 px-4 py-2 text-sm font-medium text-white"
    >
        <TriangleAlert class="size-4 shrink-0" />
        <span class="font-bold uppercase tracking-wide">Mode test</span>
        <span>
            La synchronisation est désactivée : les ventes de cette caisse ne sont PAS synchronisées avec l'admin<template v-if="depuisLibelle"> (depuis le {{ depuisLibelle }})</template>.
        </span>
        <span v-if="synchro.enAttente > 0" class="rounded bg-white/20 px-2 py-0.5 text-xs">{{ synchro.enAttente }} opération(s) gardée(s) sur cette caisse</span>
        <RouterLink :to="{ name: 'parametres' }" class="ml-auto underline underline-offset-2">Réactiver dans Paramètres</RouterLink>
    </div>
</template>

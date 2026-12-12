<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import Icone from '@/Components/Icone.vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/Components/ui/dropdown-menu';
import { useEntreesNavigation } from '@/composables/useEntreesNavigation';
import { useModeNavigation } from '@/composables/useModeNavigation';
import { couleurApp, fondApp, ICONES } from '@/lib/teintes';

// Barre de navigation flottante, fixée en bas de l'écran (alternative au menu latéral).
const route = useRoute();
const { directes, reste } = useEntreesNavigation();
const { basculer } = useModeNavigation();
const accueilActif = computed(() => route.name === 'dashboard');
const resteActif = computed(() => reste.value.some((e) => e.route === route.name));
const classeBouton = 'flex min-w-[58px] flex-col items-center gap-1 rounded-2xl px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/60';
</script>

<template>
    <nav
        class="fixed bottom-5 left-1/2 z-30 flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-1 overflow-x-auto rounded-[28px] border bg-card p-2 carte-douce"
        style="box-shadow: 0 10px 30px -12px oklch(0 0 0 / 0.18); scrollbar-width: none"
        aria-label="Navigation principale"
    >
        <RouterLink
            :to="{ name: 'dashboard' }"
            :class="classeBouton"
            :style="accueilActif ? { background: fondApp('dashboard'), color: couleurApp('dashboard') } : undefined"
        >
            <Icone nom="home" :taille="22" />
            Accueil
        </RouterLink>

        <span class="mx-1 h-8 w-px shrink-0" style="background: oklch(0.93 0 0)" />

        <RouterLink
            v-for="entree in directes"
            :key="entree.route"
            :to="{ name: entree.route }"
            :class="classeBouton"
            :style="route.name === entree.route ? { background: fondApp(entree.id), color: couleurApp(entree.id) } : undefined"
        >
            <Icone :nom="ICONES[entree.id]" :taille="22" :style="{ color: couleurApp(entree.id) }" />
            {{ entree.court }}
        </RouterLink>

        <DropdownMenu v-if="reste.length">
            <DropdownMenuTrigger as-child>
                <button
                    type="button"
                    :class="classeBouton"
                    :style="resteActif ? { background: 'oklch(0.955 0 0)', color: 'oklch(0.25 0 0)' } : undefined"
                >
                    <Icone nom="apps" :taille="22" />
                    Plus
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent class="min-w-52 rounded-2xl" side="top" align="end" :side-offset="12">
                <DropdownMenuItem v-for="entree in reste" :key="entree.route" as-child class="rounded-xl">
                    <RouterLink :to="{ name: entree.route }" class="flex items-center gap-2.5">
                        <span class="grid size-7 place-items-center rounded-lg" :style="{ background: fondApp(entree.id), color: couleurApp(entree.id) }">
                            <Icone :nom="ICONES[entree.id]" :taille="17" />
                        </span>
                        {{ entree.titre }}
                    </RouterLink>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>

        <span class="mx-1 h-8 w-px shrink-0" style="background: oklch(0.93 0 0)" />

        <button type="button" :class="[classeBouton, 'bg-muted text-foreground']" title="Revenir au menu latéral" aria-label="Revenir au menu latéral" @click="basculer">
            <Icone nom="view_sidebar" :taille="22" />
            Menu latéral
        </button>
    </nav>
</template>

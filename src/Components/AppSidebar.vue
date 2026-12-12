<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import Icone from '@/Components/Icone.vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/Components/ui/dropdown-menu';
import { libelleRole } from '@/composables/useRolesLibelles';
import { useEntreesNavigation } from '@/composables/useEntreesNavigation';
import { useModeNavigation } from '@/composables/useModeNavigation';
import { couleurApp, fondApp, ICONES } from '@/lib/teintes';
import { useSessionStore } from '@/Stores/session';

const session = useSessionStore();
const route = useRoute();
const router = useRouter();
const { groupes } = useEntreesNavigation();
const { basculer } = useModeNavigation();

const accueilActif = computed(() => route.name === 'dashboard');
const initiale = computed(() => (session.nom.trim()[0] ?? '?').toUpperCase());

function deconnecter() {
    session.deconnecter();
    router.push({ name: 'connexion' });
}
</script>

<template>
    <nav class="flex h-full w-60 shrink-0 flex-col border-r" style="background: var(--sidebar-background); border-color: var(--sidebar-border)">
        <div class="flex h-[69px] shrink-0 items-center border-b px-5" style="border-color: oklch(0.94 0 0)">
            <RouterLink :to="{ name: 'dashboard' }" class="flex min-w-0 flex-1 items-center gap-3">
                <span class="grid size-9 place-items-center rounded-[11px] bg-primary text-base font-bold text-primary-foreground">A</span>
                <span class="text-base font-light tracking-[0.28em]">ADNEXE</span>
            </RouterLink>
        </div>

        <div class="flex flex-1 flex-col gap-[18px] overflow-y-auto px-3 py-3.5" style="scrollbar-width: thin">
            <RouterLink
                :to="{ name: 'dashboard' }"
                :class="[
                    'flex h-11 shrink-0 items-center gap-3 rounded-[14px] px-3 text-[14.5px] font-semibold',
                    accueilActif ? 'bg-primary text-primary-foreground' : 'text-sidebar-foreground hover:bg-sidebar-accent',
                ]"
            >
                <span
                    class="grid size-[30px] place-items-center rounded-[9px]"
                    :style="{ background: accueilActif ? 'oklch(1 0 0 / 0.15)' : 'var(--sidebar-accent)' }"
                >
                    <Icone nom="home" :taille="19" />
                </span>
                Accueil
            </RouterLink>

            <div v-for="groupe in groupes" :key="groupe.titre" class="flex shrink-0 flex-col gap-0.5">
                <span class="px-3 pb-1.5 text-[11.5px] font-semibold uppercase tracking-[0.08em] text-[var(--faint)]">{{ groupe.titre }}</span>
                <RouterLink
                    v-for="entree in groupe.entrees"
                    :key="entree.route"
                    :to="{ name: entree.route }"
                    :class="[
                        'flex h-[42px] shrink-0 items-center gap-3 overflow-hidden whitespace-nowrap rounded-[14px] px-3 text-sm text-sidebar-foreground hover:bg-sidebar-accent',
                        route.name === entree.route ? 'bg-sidebar-accent font-semibold' : 'font-medium',
                    ]"
                >
                    <span
                        class="grid size-[30px] shrink-0 place-items-center rounded-[9px]"
                        :style="{ background: fondApp(entree.id), color: couleurApp(entree.id) }"
                    >
                        <Icone :nom="ICONES[entree.id]" :taille="18" />
                    </span>
                    <span class="truncate">{{ entree.titre }}</span>
                </RouterLink>
            </div>
        </div>

        <div class="shrink-0 px-3 pb-3">
            <button
                type="button"
                class="flex h-11 w-full items-center gap-3 rounded-xl border px-3 text-left text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent"
                style="border-color: var(--sidebar-border)"
                title="Cacher ce menu et utiliser une barre de navigation flottante en bas de l'écran"
                @click="basculer"
            >
                <Icone nom="dock_to_bottom" :taille="20" />
                Barre flottante
            </button>
        </div>

        <DropdownMenu>
            <DropdownMenuTrigger as-child>
                <button type="button" class="flex items-center gap-2.5 border-t px-4 py-3.5 text-left hover:bg-sidebar-accent/50" style="border-color: var(--sidebar-border)">
                    <span class="grid size-9 place-items-center rounded-full bg-sidebar-accent text-sm font-semibold">{{ initiale }}</span>
                    <span class="flex min-w-0 flex-1 flex-col">
                        <span class="truncate text-sm font-semibold">{{ session.nom }}</span>
                        <span class="truncate text-xs text-muted-foreground">{{ libelleRole(session.role) }}</span>
                    </span>
                    <Icone nom="unfold_more" :taille="20" />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent class="min-w-56 rounded-2xl" side="top" align="start" :side-offset="6">
                <DropdownMenuItem class="rounded-xl" @click="router.push({ name: 'profil' })">
                    <Icone nom="person" :taille="18" /> Profil
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem class="rounded-xl" @click="deconnecter">
                    <Icone nom="logout" :taille="18" /> Se déconnecter
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    </nav>
</template>

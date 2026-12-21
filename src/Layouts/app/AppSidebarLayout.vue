<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue';
import { useRouter } from 'vue-router';
import AlerteEnvoisEnRetard from '@/Components/AlerteEnvoisEnRetard.vue';
import AppSidebar from '@/Components/AppSidebar.vue';
import AppSidebarHeader from '@/Components/AppSidebarHeader.vue';
import BarreFlottante from '@/Components/BarreFlottante.vue';
import BandeauSynchroDesactivee from '@/Components/BandeauSynchroDesactivee.vue';
import CommandePalette from '@/Components/CommandePalette.vue';
import { useCommande } from '@/composables/useCommande';
import { useModeNavigation } from '@/composables/useModeNavigation';
import { useConfigStore } from '@/Stores/config';
import { useSessionStore } from '@/Stores/session';

// `titre` n'est plus affiché (le menu indique la page) mais reste accepté : toutes les vues le passent.
defineProps<{ titre?: string }>();

const router = useRouter();
const config = useConfigStore();
const session = useSessionStore();
const { ouverte, ouvrir, fermer } = useCommande();
const { flottante } = useModeNavigation();
let intervalleVerification: ReturnType<typeof setInterval> | null = null;

async function verifierSessionSilencieusement() {
    if (!session.userId) return;

    try {
        await config.charger();
        if (!config.licenceValide) {
            session.deconnecter();
            await router.replace({ name: 'licence' });
            return;
        }

        const resultat = await window.api.auth.verifierSession(session.userId);
        if (!resultat.ok) {
            session.deconnecter();
            await router.replace({ name: 'connexion' });
        }
    } catch {
        // Hors-ligne ou IPC temporairement indisponible : on ne coupe pas
        // une session valide tant qu'il n'y a pas de réponse ferme locale.
    }
}

const actif = (m: 'ticket' | 'bagage' | 'courrier' | 'courrier_international') => session.peutModule(m) && config.moduleActif(m);

// Raccourcis de la charte : Ctrl/⌘ K palette · F1 tickets · F2 nouveau bagage · F3 courrier · F4 international.
function clavier(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ouverte.value ? fermer() : ouvrir(); return; }
    if (ouverte.value) return; // la palette gère ses propres touches
    const aller = (nom: string, query?: Record<string, string>) => { e.preventDefault(); void router.push({ name: nom, query }); };
    if (e.key === 'F1' && actif('ticket')) aller('vente');
    else if (e.key === 'F2' && actif('bagage')) aller('bagages', { nouveau: '1' });
    else if (e.key === 'F3' && actif('courrier')) aller('courrier');
    else if (e.key === 'F4' && actif('courrier_international')) aller('courrier-international');
}

onMounted(() => {
    void verifierSessionSilencieusement();
    intervalleVerification = setInterval(() => void verifierSessionSilencieusement(), 60_000);
    window.addEventListener('keydown', clavier);
});

onUnmounted(() => {
    if (intervalleVerification) clearInterval(intervalleVerification);
    window.removeEventListener('keydown', clavier);
});
</script>

<template>
    <!-- Le bandeau « Mode test » couvre toute la largeur, au-dessus du menu ET de l'en-tête :
         ainsi la ligne sous le logo et celle de l'en-tête restent alignées. -->
    <div class="flex h-svh min-h-0 flex-col overflow-hidden bg-[var(--page)] text-foreground">
        <BandeauSynchroDesactivee />
        <div class="flex min-h-0 flex-1">
            <AppSidebar v-if="!flottante.value" />
            <div class="flex min-w-0 flex-1 flex-col">
                <AppSidebarHeader :titre="titre" />
                <main :class="['min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-9 pt-6', flottante.value ? 'pb-32' : 'pb-16']">
                    <div class="mx-auto w-full max-w-[1280px]">
                        <slot />
                    </div>
                </main>
            </div>
        </div>
        <BarreFlottante v-if="flottante.value" />
        <AlerteEnvoisEnRetard />
        <CommandePalette />
    </div>
</template>

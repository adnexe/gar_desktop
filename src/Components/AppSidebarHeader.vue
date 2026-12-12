<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { toast } from 'vue-sonner';
import Icone from '@/Components/Icone.vue';
import ThemeToggle from '@/Components/ThemeToggle.vue';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/Components/ui/dropdown-menu';
import { useCommande } from '@/composables/useCommande';
import { useModeNavigation } from '@/composables/useModeNavigation';
import { libelleRole } from '@/composables/useRolesLibelles';
import { useConfigStore } from '@/Stores/config';
import { useSessionStore } from '@/Stores/session';
import { useSynchroStore } from '@/Stores/synchro';

defineProps<{ titre?: string }>();

const config = useConfigStore();
const session = useSessionStore();
const router = useRouter();
const { flottante } = useModeNavigation();
const initiale = computed(() => (session.nom.trim()[0] ?? '?').toUpperCase());
function deconnecter() {
    session.deconnecter();
    void router.push({ name: 'connexion' });
}
const synchro = useSynchroStore();
const { ouvrir: ouvrirPalette } = useCommande();
const synchronisationEnCours = ref(false);
const enLigne = ref(typeof navigator === 'undefined' ? true : navigator.onLine);
const majReseau = () => { enLigne.value = navigator.onLine; };
let minuterieSynchro: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
    window.addEventListener('online', majReseau);
    window.addEventListener('offline', majReseau);
    void synchro.charger();
    minuterieSynchro = setInterval(() => void synchro.charger(), 15_000);
});
onUnmounted(() => {
    window.removeEventListener('online', majReseau);
    window.removeEventListener('offline', majReseau);
    if (minuterieSynchro) clearInterval(minuterieSynchro);
});

// Pastille et libellé du bouton de synchro (charte : ambre = en attente, vert = tout est parti).
const attente = computed(() => synchro.enAttente + synchro.refuses);
const pointSynchro = computed(() => !synchro.active || attente.value > 0 || !enLigne.value ? 'var(--etat-attente)' : 'var(--etat-ok)');
const libelleSynchro = computed(() => {
    if (synchronisationEnCours.value) return 'Envoi en cours…';
    if (!synchro.active) return 'Mode test';
    if (!enLigne.value) return attente.value > 0 ? `Hors ligne · ${attente.value} en attente` : 'Hors ligne';
    return attente.value > 0 ? `${attente.value} en attente` : 'En ligne';
});

async function synchroniserVersAdmin() {
    if (synchronisationEnCours.value) return;
    synchronisationEnCours.value = true;
    const debut = Date.now();

    try {
        const resultat = await window.api.config.synchroniserMaintenant();
        void synchro.charger();
        if (resultat.desactivee) {
            toast.warning('Synchronisation désactivée (mode test) : rien n\'a été envoyé à l\'admin.');
        } else if (resultat.refuses > 0) {
            toast.warning('Synchronisation partielle. Prévenez votre responsable.');
        } else if (resultat.enAttente > 0) {
            toast.info('Certaines données restent à envoyer. La synchronisation continuera automatiquement.');
        } else {
            toast.success('Les données de ce poste sont synchronisées.');
        }
    } catch {
        toast.error('Synchronisation indisponible pour le moment. Réessayez plus tard.');
    } finally {
        const delaiRestant = 500 - (Date.now() - debut);
        if (delaiRestant > 0) await new Promise((resolve) => setTimeout(resolve, delaiRestant));
        synchronisationEnCours.value = false;
    }
}

// Mise à jour prête : installée automatiquement à la prochaine fermeture de
// l'app (jamais en pleine vente) — juste un signe discret pour rassurer.
const miseAJourPrete = ref<string | null>(null);
let desabonnerMiseAJour: (() => void) | null = null;

onMounted(() => {
    desabonnerMiseAJour = window.api.miseAJour.surMiseAJourPrete((version) => {
        miseAJourPrete.value = version;
    });
});
onUnmounted(() => desabonnerMiseAJour?.());

const joursAbonnementRestants = computed(() => {
    if (!config.licence?.date_expiration) return null;

    return differenceEnJours(dateDuJourIso(), config.licence.date_expiration);
});
const etatAbonnement = computed(() => {
    if (!config.licence) return 'aucune';
    if (!config.licence.actif || config.licence.statut === 'desactivee') return 'desactive';
    if (config.licence.statut === 'expiree' || (joursAbonnementRestants.value ?? -1) < 0) return 'expire';
    if ((joursAbonnementRestants.value ?? 99) <= 7) return 'bientot';

    return 'actif';
});
const libelleAbonnementNavbar = computed(() => {
    if (etatAbonnement.value === 'aucune') return 'Aucune licence';
    if (etatAbonnement.value === 'desactive') return 'Abonnement désactivé';
    if (etatAbonnement.value === 'expire') return 'Abonnement expiré';

    const jours = joursAbonnementRestants.value;
    if (jours === null || Number.isNaN(jours)) return 'Abonnement';
    if (jours === 0) return "Expire aujourd'hui";
    if (jours === 1) return 'Expire demain';

    return `Abonnement ${jours.toLocaleString('fr-FR')} j`;
});
const titreAbonnement = computed(() => {
    if (!config.licence) return "Aucune licence locale n'est enregistrée.";

    return `${libelleAbonnementNavbar.value} · fin le ${formatDate(config.licence.date_expiration)}`;
});
// Vert de la charte quand tout va bien ; ambre/rouge pour les cas qui demandent une action.
const styleAbonnement = computed(() => {
    switch (etatAbonnement.value) {
        case 'actif': return { background: 'oklch(0.95 0.045 150)', borderColor: 'oklch(0.87 0.08 150)', color: 'oklch(0.42 0.12 150)' };
        case 'bientot': return { background: 'oklch(0.96 0.05 80)', borderColor: 'oklch(0.88 0.09 80)', color: 'oklch(0.45 0.12 70)' };
        case 'expire': return { background: 'oklch(0.95 0.04 25)', borderColor: 'oklch(0.87 0.08 25)', color: 'oklch(0.45 0.17 25)' };
        default: return { background: 'oklch(0.96 0 0)', borderColor: 'oklch(0.9 0 0)', color: 'oklch(0.48 0 0)' };
    }
});
const iconeAbonnement = computed(() => (etatAbonnement.value === 'actif' ? 'verified' : 'warning'));

function dateDuJourIso() {
    const maintenant = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');

    return `${maintenant.getFullYear()}-${pad(maintenant.getMonth() + 1)}-${pad(maintenant.getDate())}`;
}

function dateVersUtc(date: string) {
    const [annee, mois, jour] = date.slice(0, 10).split('-').map(Number);

    return Date.UTC(annee, mois - 1, jour);
}

function differenceEnJours(debut: string, fin: string) {
    return Math.floor((dateVersUtc(fin) - dateVersUtc(debut)) / 86_400_000);
}

function formatDate(date: string | null | undefined) {
    if (!date) return 'non définie';

    const [annee, mois, jour] = date.slice(0, 10).split('-').map(Number);
    if (!annee || !mois || !jour) return date;

    return new Intl.DateTimeFormat('fr-FR').format(new Date(annee, mois - 1, jour));
}
</script>

<template>
    <header class="sticky top-0 z-20 flex h-[69px] shrink-0 items-center gap-3.5 border-b bg-card px-9" style="border-color: oklch(0.92 0 0)">
        <RouterLink v-if="flottante.value" :to="{ name: 'dashboard' }" class="mr-2 flex shrink-0 items-center gap-3">
            <span class="grid size-9 place-items-center rounded-[11px] bg-primary text-base font-bold text-primary-foreground">A</span>
            <span class="text-base font-light tracking-[0.28em]">ADNEXE</span>
        </RouterLink>

        <button
            type="button"
            class="flex h-10 min-w-11 flex-[0_1_380px] items-center gap-2.5 overflow-hidden rounded-full border bg-muted pl-3.5 pr-2 text-sm text-muted-foreground"
            style="border-color: oklch(0.9 0 0)"
            @click="ouvrirPalette"
        >
            <Icone nom="search" :taille="20" class="shrink-0" />
            <span class="min-w-0 flex-1 truncate text-left">Chercher une vente, un client…</span>
            <span class="min-w-0 shrink overflow-hidden rounded-[7px] border bg-card px-[7px] py-[3px] font-mono text-[11.5px]" style="border-color: oklch(0.9 0 0)">Ctrl K</span>
        </button>

        <div class="flex-1" />

        <div class="flex shrink-0 items-center gap-2">
            <span
                v-if="miseAJourPrete"
                class="flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium"
                style="background: oklch(0.95 0.045 150); border-color: oklch(0.87 0.08 150); color: oklch(0.42 0.12 150)"
                :title="`Version ${miseAJourPrete} téléchargée — s'installera au prochain redémarrage de l'app.`"
            >
                <Icone nom="system_update" :taille="17" />Mise à jour prête
            </span>
            <span
                v-if="config.licence?.code_poste"
                class="flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium"
                style="background: oklch(0.95 0.035 250); border-color: oklch(0.88 0.06 250); color: oklch(0.45 0.15 250)"
                title="Numéro de ce poste"
            >
                <Icone nom="desktop_windows" :taille="17" />Poste {{ config.licence.code_poste }}
            </span>
            <span
                v-if="config.licence"
                class="flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium"
                :style="styleAbonnement"
                :title="titreAbonnement"
            >
                <Icone :nom="iconeAbonnement" :taille="17" />{{ libelleAbonnementNavbar.replace('Abonnement ', 'Abonnement · ') }}
            </span>
            <button
                type="button"
                class="flex h-9 shrink-0 items-center gap-[7px] rounded-full border bg-card px-3 text-[13px] disabled:opacity-60"
                style="border-color: oklch(0.9 0 0)"
                title="Synchroniser maintenant"
                aria-label="Synchroniser vers admin"
                :disabled="synchronisationEnCours"
                :aria-busy="synchronisationEnCours"
                @click="synchroniserVersAdmin"
            >
                <span class="size-2 rounded-full" :style="{ background: pointSynchro }" />
                {{ libelleSynchro }}
                <Icone nom="sync" :taille="16" :class="{ 'animate-spin': synchronisationEnCours }" />
            </button>
            <ThemeToggle />
            <DropdownMenu v-if="flottante.value">
                <DropdownMenuTrigger as-child>
                    <button type="button" class="grid size-9 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground" :title="session.nom">{{ initiale }}</button>
                </DropdownMenuTrigger>
                <DropdownMenuContent class="min-w-56 rounded-2xl" align="end" :side-offset="8">
                    <DropdownMenuLabel class="flex flex-col font-normal">
                        <span class="text-sm font-semibold">{{ session.nom }}</span>
                        <span class="text-xs text-muted-foreground">{{ libelleRole(session.role) }}</span>
                    </DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem class="rounded-xl" @click="router.push({ name: 'profil' })"><Icone nom="person" :taille="18" /> Profil</DropdownMenuItem>
                    <DropdownMenuItem class="rounded-xl" @click="deconnecter"><Icone nom="logout" :taille="18" /> Se déconnecter</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    </header>
</template>

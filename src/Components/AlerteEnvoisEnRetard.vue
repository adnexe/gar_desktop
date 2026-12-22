<script lang="ts">
// Partagé entre les écrans (le composant est recréé à chaque changement de page) :
// moment de la dernière frappe ou du dernier geste de l'agent. 0 = pas encore d'activité,
// l'alerte peut donc s'afficher dès l'ouverture de la caisse.
let derniereActivite = 0;
const INACTIVITE_MS = 60_000;
const RAPPEL_MINUTES = 120;
const GESTES = ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const;
const noterActivite = () => { derniereActivite = Date.now(); };
</script>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { toast } from 'vue-sonner';
import Icone from '@/Components/Icone.vue';
import { Button } from '@/Components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/Components/ui/dialog';
import { useSynchroStore } from '@/Stores/synchro';

// Alerte au centre de l'écran : personne ne peut dire « je ne savais pas » que les
// ventes ne remontent plus. Une fois fermée, elle revient toutes les 2 h tant que rien ne part.
const synchro = useSynchroStore();
const maintenant = ref(Date.now());
const envoi = ref(false);

// Aperçu (développement seulement) : Ctrl/⌘ + Maj + A montre la carte avec des chiffres
// d'exemple, sans attendre une vraie coupure. Absent de l'application installée.
const apercu = ref(false);
function raccourciApercu(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === 'KeyA') {
        e.preventDefault();
        apercu.value = !apercu.value;
    }
}
let minuterie: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
    if (import.meta.env.DEV) window.addEventListener('keydown', raccourciApercu);
    for (const geste of GESTES) window.addEventListener(geste, noterActivite, { capture: true, passive: true });
    minuterie = setInterval(() => { maintenant.value = Date.now(); }, 15_000);
});
onUnmounted(() => {
    window.removeEventListener('keydown', raccourciApercu);
    for (const geste of GESTES) window.removeEventListener(geste, noterActivite, { capture: true });
    if (minuterie) clearInterval(minuterie);
});

const visible = computed(() => apercu.value || (synchro.enRetard && maintenant.value >= synchro.alerteReporteeJusqua));
// Ne jamais couper une vente : on attend qu'aucune fenêtre de saisie ne soit ouverte et
// que l'agent n'ait rien touché depuis une minute.
const ouverte = ref(false);
const agentDisponible = () =>
    Date.now() - derniereActivite >= INACTIVITE_MS && !document.querySelector('[role="dialog"]');
watch(
    [visible, maintenant],
    () => {
        if (!visible.value) ouverte.value = false;
        else if (!ouverte.value && (apercu.value || agentDisponible())) ouverte.value = true;
    },
    { immediate: true },
);

const infos = computed(() => (apercu.value
    ? {
        enAttente: 37,
        dernierEnvoiAt: new Date(maintenant.value - 6 * 3_600_000).toISOString(),
    }
    : { enAttente: synchro.enAttente, dernierEnvoiAt: synchro.dernierEnvoiAt }));

function plusTard() {
    if (apercu.value) apercu.value = false;
    else synchro.reporterAlerte(RAPPEL_MINUTES);
}

function ilYA(iso: string | null): string {
    if (!iso) return 'jamais';
    const minutes = Math.max(0, Math.floor((maintenant.value - Date.parse(iso)) / 60_000));
    if (minutes < 60) return `il y a ${minutes} min`;
    const heures = Math.floor(minutes / 60);
    if (heures < 48) return `il y a ${heures} h`;

    return `il y a ${Math.floor(heures / 24)} jours`;
}

async function envoyer() {
    if (apercu.value) { toast.info('Aperçu : rien n\'est envoyé.'); return; }
    if (envoi.value) return;
    envoi.value = true;
    try {
        const resultat = await window.api.config.synchroniserMaintenant();
        await synchro.charger();
        if (resultat.enAttente === 0 && resultat.refuses === 0) toast.success('Tout est envoyé à l\'admin.');
        else if (synchro.enRetard) toast.warning('L\'envoi ne passe toujours pas. Vérifiez la connexion Internet du poste.');
        else toast.info('L\'envoi a repris.');
    } catch {
        toast.error('Envoi impossible pour le moment.');
    } finally {
        envoi.value = false;
    }
}
</script>

<template>
    <Dialog :open="ouverte" @update:open="(valeur: boolean) => { if (!valeur) plusTard(); }">
        <DialogContent class="gap-0 overflow-hidden p-0 sm:max-w-[440px]" :show-close-button="false">
            <!-- Bandeau rouge : la cause d'abord, lisible de loin. -->
            <div class="flex flex-col items-center gap-3 bg-red-600 px-7 pb-6 pt-7 text-center text-white">
                <span class="grid size-20 place-items-center rounded-full bg-white/15">
                    <Icone nom="wifi_off" :taille="48" />
                </span>
                <DialogTitle class="text-[26px] font-bold leading-tight">
                    Ce poste n'est pas connecté à Internet
                </DialogTitle>
            </div>

            <div class="flex flex-col gap-4 px-7 py-5 text-center">
                <DialogDescription class="text-lg font-semibold leading-snug text-foreground">
                    Connectez-le à Internet pour que vos données remontent.
                </DialogDescription>
                <p class="m-0 text-sm text-muted-foreground">
                    Wi-Fi, câble ou partage de connexion du téléphone, puis appuyez sur « Envoyer maintenant ».
                </p>
                <p class="m-0 rounded-[14px] bg-muted px-4 py-3 text-sm">
                    <span class="font-semibold">{{ infos.enAttente }} {{ infos.enAttente > 1 ? 'données' : 'donnée' }}</span>
                    {{ infos.enAttente > 1 ? 'attendent' : 'attend' }} sur ce poste · dernier envoi {{ ilYA(infos.dernierEnvoiAt) }}.
                    Rien n'est perdu.
                </p>
                <p class="m-0 text-xs text-muted-foreground">Internet fonctionne déjà ? Prévenez votre responsable.</p>
            </div>

            <div class="grid grid-cols-2 gap-2.5 border-t px-7 py-4">
                <Button variant="outline" @click="plusTard">Rappeler dans 2 h</Button>
                <Button :disabled="envoi" @click="envoyer">
                    <Icone nom="sync" :taille="18" :class="{ 'animate-spin': envoi }" />
                    {{ envoi ? 'Envoi…' : 'Envoyer maintenant' }}
                </Button>
            </div>
        </DialogContent>
    </Dialog>
</template>

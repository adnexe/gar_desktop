<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { Check, Smartphone } from '@lucide/vue';
import QrcodeVue from 'qrcode.vue';
import { Button } from '@/Components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/Components/ui/dialog';
import { Spinner } from '@/Components/ui/spinner';
import type { ModulePaiement } from '@/types/paiement';

/**
 * Les ventes en attente du paiement du client. Rien n'est comptabilisé avant
 * « Confirmer », qui vérifie en ligne puis fait imprimer.
 */
const props = withDefaults(
    defineProps<{ userId: number; impressionEnCours: boolean; liste?: boolean; module?: ModulePaiement }>(),
    { module: 'ticket' },
);
const emit = defineEmits<{ imprimer: [uuid: string]; libere: [] }>();

interface Attente { uuid: string; numero: string; numero_place: number | null; total: number; telephone: string }
interface Etat { etat: 'en_attente' | 'paye' | 'annule' | 'expire'; page: string; page_qr?: string; expire_at: string }

const attentes = ref<Attente[]>([]);
const ouvert = ref<Attente | null>(null);
const etat = ref<Etat | null>(null);
const erreur = ref('');
const occupe = ref(false);
const verification = ref<string | null>(null);
// Confirmer et annuler passent d'abord par une alerte : un clic de travers
// imprimerait un billet ou relâcherait la place du client.
const alerte = ref<{ action: 'confirmer' | 'annuler'; billet: Attente } | null>(null);
let minuteur: ReturnType<typeof setInterval> | undefined;

const NOMS: Record<ModulePaiement, string> = {
    ticket: 'Billet', bagage: 'Bagage', courrier: 'Courrier', courrier_international: 'Courrier international',
};
// Seul un billet retient une place ; les autres ventes sortent sur un reçu.
const billet = computed(() => props.module === 'ticket');
const document = computed(() => (billet.value ? 'billet' : 'reçu'));
const designation = (a: Attente) => `${NOMS[props.module]} ${a.numero}${a.numero_place ? ` · place ${a.numero_place}` : ''}`;

const perime = computed(() => etat.value?.etat === 'expire' || etat.value?.etat === 'annule');

const fcfa = (n: number) => `${new Intl.NumberFormat('fr-FR').format(n)} FCFA`;
// Un téléphone ne peut pas ouvrir une adresse propre à cet ordinateur.
const adresseLocale = computed(() => /\/\/(127\.0\.0\.1|localhost)[:/]/.test(etat.value?.page_qr ?? ''));
const limite = computed(() => etat.value
    ? new Date(etat.value.expire_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : '');

async function recharger() {
    const reponse = await window.api.paiement.enAttente(props.userId, props.module);
    if (reponse.ok) attentes.value = (reponse.donnees as Attente[]) ?? [];
    if (ouvert.value && !attentes.value.some((a) => a.uuid === ouvert.value?.uuid)) fermer();
}

async function verifier() {
    const attente = ouvert.value;
    if (!attente) return;
    const reponse = await window.api.paiement.statut(attente.uuid, props.module);
    if (ouvert.value?.uuid !== attente.uuid) return;
    if (!reponse.ok) erreur.value = reponse.erreur ?? '';
    else if ((reponse.donnees as Etat).etat !== 'en_attente') erreur.value = '';
    if (reponse.ok) etat.value = reponse.donnees as Etat;
}

function fermer() {
    ouvert.value = null;
    etat.value = null;
    erreur.value = '';
    clearInterval(minuteur);
}

function ouvrir(attente: Attente) {
    fermer();
    ouvert.value = attente;
    verifier();
    minuteur = setInterval(() => { if (etat.value?.etat !== 'paye') verifier(); }, 5000);
}

/** Le client dit avoir payé : on le vérifie, et seul un paiement reçu fait sortir le document. */
async function confirmer(attente: Attente) {
    verification.value = attente.uuid;
    erreur.value = '';
    let reponse = await window.api.paiement.statut(attente.uuid, props.module);
    // Admin n'interroge l'opérateur qu'une fois toutes les 3 secondes : on redemande.
    if (reponse.ok && (reponse.donnees as Etat).etat === 'en_attente') {
        await new Promise((fin) => setTimeout(fin, 3500));
        reponse = await window.api.paiement.statut(attente.uuid, props.module);
    }
    verification.value = null;

    const recu = reponse.ok ? (reponse.donnees as Etat) : null;
    if (recu?.etat === 'paye') {
        fermer();
        emit('imprimer', attente.uuid);
        return;
    }
    if (ouvert.value?.uuid !== attente.uuid) ouvrir(attente);
    etat.value = recu ?? etat.value;
    erreur.value = !reponse.ok ? (reponse.erreur ?? '')
        : recu?.etat === 'en_attente' ? 'Le paiement n’est pas encore reçu. Demandez au client de terminer sur son téléphone, puis confirmez à nouveau.' : '';
}

async function annuler(attente: Attente) {
    occupe.value = true;
    const reponse = await window.api.paiement.annuler(attente.uuid, props.module);
    occupe.value = false;
    if (!reponse.ok) {
        // Refusé (déjà payé, admin injoignable) : la fenêtre dit pourquoi.
        if (ouvert.value?.uuid !== attente.uuid) ouvrir(attente);
        erreur.value = reponse.erreur ?? '';
        await verifier();
        return;
    }
    if (ouvert.value?.uuid === attente.uuid) fermer();
    await recharger();
    emit('libere');
}

function validerAlerte() {
    const demande = alerte.value;
    if (!demande) return;
    alerte.value = null;
    if (demande.action === 'confirmer') confirmer(demande.billet);
    else annuler(demande.billet);
}

/** Ouvre la vente qu'on vient de lancer. */
async function suivre(uuid: string) {
    await recharger();
    const attente = attentes.value.find((a) => a.uuid === uuid);
    if (attente) ouvrir(attente);
}

defineExpose({ recharger, suivre });
onMounted(recharger);
onUnmounted(() => clearInterval(minuteur));
</script>

<template>
    <!-- La liste ne s'affiche que sur la page Vente : dans la fenêtre de vente,
         elle se mélangeait avec le billet en cours. -->
    <div v-if="liste && attentes.length" class="carte-douce shrink-0 overflow-hidden rounded-[20px] border bg-card text-sm">
        <p class="m-0 flex items-center gap-2 px-5 pt-2.5 pb-1.5 text-muted-foreground">
            <Smartphone class="size-4" /> Mobile money — non comptabilisé avant confirmation
        </p>
        <ul class="m-0 list-none divide-y p-0">
            <li v-for="a in attentes" :key="a.uuid" class="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-1.5">
                <span class="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">En attente</span>
                <button type="button" class="flex-1 text-left underline-offset-2 hover:underline" :aria-label="`Détail du paiement ${a.numero}`" @click="ouvrir(a)">
                    <span class="font-mono text-[13px]">{{ a.numero }}</span>
                    <template v-if="a.numero_place"> · place {{ a.numero_place }}</template> · {{ a.telephone }}
                </button>
                <span class="font-semibold tabular-nums">{{ fcfa(a.total) }}</span>
                <Button size="sm" variant="outline" :disabled="occupe || verification !== null || impressionEnCours" @click="alerte = { action: 'annuler', billet: a }">
                    Annuler
                </Button>
                <Button size="sm" :disabled="occupe || verification !== null || impressionEnCours" @click="alerte = { action: 'confirmer', billet: a }">
                    <Spinner v-if="verification === a.uuid" />
                    <Check v-else />
                    Confirmer
                </Button>
            </li>
        </ul>
    </div>

    <Dialog :open="ouvert !== null && alerte === null" @update:open="(o: boolean) => !o && fermer()">
        <DialogContent v-if="ouvert" class="sm:max-w-lg" @open-auto-focus="(e: Event) => e.preventDefault()">
            <DialogHeader>
                <DialogTitle>{{ etat?.etat === 'paye' ? 'Paiement reçu' : 'En attente du paiement' }}</DialogTitle>
                <DialogDescription>{{ designation(ouvert) }} · {{ fcfa(ouvert.total) }}</DialogDescription>
            </DialogHeader>

            <p v-if="erreur" class="m-0 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{{ erreur }}</p>

            <p v-if="etat?.etat === 'paye'" class="m-0 rounded-[14px] border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
                Le client a payé. Confirmez pour enregistrer la vente et imprimer son {{ document }}.
            </p>
            <p v-else-if="etat?.etat === 'expire' || etat?.etat === 'annule'" class="m-0 rounded-[14px] border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
                Le délai de paiement est passé. {{ billet ? 'Libérez la place' : 'Annulez cet enregistrement' }}, puis recommencez si le client le souhaite.
            </p>
            <div v-else class="flex flex-col items-center gap-3 rounded-[14px] border bg-muted/30 p-4 text-center">
                <!-- La caissière scanne ce code : son téléphone affiche celui du client. -->
                <figure v-if="etat?.page_qr" class="m-0 flex flex-col items-center gap-2">
                    <figcaption class="text-sm text-muted-foreground">Scannez avec votre téléphone, puis montrez le code au client</figcaption>
                    <span class="rounded-[12px] bg-white p-2">
                        <QrcodeVue :value="etat.page_qr" :size="180" level="M" render-as="svg" />
                    </span>
                </figure>
                <p v-if="limite" class="m-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                    <Spinner class="size-4" /> à payer avant {{ limite }}
                </p>
                <p v-if="adresseLocale" class="m-0 text-xs text-amber-700 dark:text-amber-400">
                    Adresse propre à cet ordinateur : un téléphone ne peut pas l'ouvrir.
                </p>
            </div>

            <DialogFooter class="gap-2">
                <Button v-if="etat?.etat !== 'paye'" variant="ghost" :disabled="occupe || verification !== null" @click="alerte = { action: 'annuler', billet: ouvert }">
                    <Spinner v-if="occupe" />
                    {{ !perime ? 'Annuler le paiement' : billet ? 'Libérer la place' : 'Annuler l’enregistrement' }}
                </Button>
                <Button variant="outline" @click="fermer">Continuer à vendre</Button>
                <Button v-if="etat?.etat !== 'expire' && etat?.etat !== 'annule'" :disabled="occupe || verification !== null || impressionEnCours" @click="alerte = { action: 'confirmer', billet: ouvert }">
                    <Spinner v-if="verification === ouvert.uuid" />
                    <Check v-else />
                    {{ verification === ouvert.uuid ? 'Vérification…' : 'Confirmer' }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>

    <Dialog :open="alerte !== null" @update:open="(o: boolean) => !o && (alerte = null)">
        <DialogContent v-if="alerte" role="alertdialog" class="sm:max-w-md" @open-auto-focus="(e: Event) => e.preventDefault()">
            <DialogHeader>
                <DialogTitle>
                    {{ alerte.action === 'confirmer' ? 'Confirmer le paiement ?' : !perime ? 'Annuler le paiement ?' : billet ? 'Libérer la place ?' : 'Annuler l’enregistrement ?' }}
                </DialogTitle>
                <DialogDescription>{{ designation(alerte.billet) }} · {{ fcfa(alerte.billet.total) }}</DialogDescription>
            </DialogHeader>
            <p class="m-0 text-sm">
                {{ alerte.action === 'confirmer'
                    ? `Le paiement va être vérifié. S’il est reçu, la vente est enregistrée et le ${document} s’imprime.`
                    : billet ? 'La place sera libérée et le billet ne sera pas vendu. Prévenez le client de ne pas payer.'
                        : 'L’enregistrement sera annulé. Prévenez le client de ne pas payer.' }}
            </p>
            <DialogFooter class="gap-2">
                <Button variant="outline" @click="alerte = null">Non, revenir</Button>
                <Button :variant="alerte.action === 'annuler' ? 'destructive' : 'default'" @click="validerAlerte">
                    {{ alerte.action === 'confirmer' ? 'Oui, confirmer' : perime && billet ? 'Oui, libérer' : 'Oui, annuler' }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

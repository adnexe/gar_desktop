<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { CircleCheck, CircleX, ExternalLink, RefreshCw } from '@lucide/vue';
import QrcodeVue from 'qrcode.vue';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import PageEntete from '@/Components/PageEntete.vue';
import DetailVersement, { detailModules, fcfa, MODES, MODULES, type VersementLigne as Versement } from '@/Components/DetailVersement.vue';
import RepartitionModules, { type VoyageAVerser } from '@/Components/RepartitionModules.vue';
import { Button } from '@/Components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/Components/ui/dialog';
import { Input } from '@/Components/ui/input';
import { Label } from '@/Components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/Components/ui/select';

interface Journee { date: string; vendu: number; verse: number; reste: number; payable: number; ventes: Record<string, number>; modules: Record<string, { reste: number; payable: number }>; versements?: Versement[] }
interface Paiement {
    uuid: string; statut: 'en_attente' | 'reussi' | 'echoue'; date_vente: string; montant: number; frais: number; total: number;
    moyen: string; motif: string | null; url: string | null; versement: string | null;
}
interface Situation {
    indisponible: string | null; moyens: Record<string, string>; minimum: number; maximum: number;
    journees: Journee[]; voyages?: VoyageAVerser[]; absentes?: { nombre: number; montant: number; motif: string | null }; en_attente: Paiement[]; nonEnvoyees: number;
}

const dateLocale = () => new Date().toLocaleDateString('en-CA');
/** La journée affichée : au changement de date, l'écran repart sur la nouvelle. */
let jourAffiche = dateLocale();

const situation = ref<Situation | null>(null);
const erreur = ref('');
const chargement = ref(true);

const jour = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const voyages = computed(() => situation.value?.voyages ?? []);
const libelleVoyage = (uuid?: string | null) => voyages.value.find((v) => v.uuid === uuid)?.libelle;
/** La ligne de versement ouverte en détail. */
const detail = ref<Versement | null>(null);
const totalReste = computed(() => situation.value?.journees.reduce((somme, j) => somme + j.reste, 0) ?? 0);
const enAttenteSur = (date: string) => situation.value?.en_attente.some((p) => p.date_vente === date) ?? false;

async function charger() {
    chargement.value = true;
    jourAffiche = dateLocale();
    const reponse = await window.api.versement.situation();
    chargement.value = false;
    erreur.value = reponse.ok ? '' : reponse.message;
    if (reponse.ok) situation.value = reponse.donnees as Situation;
}

// ------------------------------------------------------------- saisie
const journee = ref<Journee | null>(null);
const montant = ref<number | string>('');
/** Ce que le montant paie, module par module. */
const montants = ref<Record<string, number | string>>({});
/** Vide à l'ouverture : on doit dire pour quel voyage on verse les billets. */
const voyageChoisi = ref('');
const moyen = ref('wave');
const envoi = ref(false);
const erreurSaisie = ref('');

const synchronisation = ref(false);
/** Pourquoi « Verser » n'a rien ouvert. */
const avis = ref('');

/** On envoie d'abord les ventes à admin : on ne paie que lorsqu'il ne manque rien. */
async function verser() {
    if (synchronisation.value) return;
    synchronisation.value = true;
    avis.value = '';
    await charger();
    synchronisation.value = false;
    const j = situation.value?.journees[0];
    if (erreur.value || !j) return;
    if (j.payable < situation.value!.minimum) {
        avis.value = 'Rien ne peut être versé pour le moment : voyez la raison ci-dessous.';
        return;
    }
    journee.value = j;
    voyageChoisi.value = '';
    montants.value = {};
    montant.value = '';
    erreurSaisie.value = '';
}

const payables = computed(() => Object.fromEntries(
    Object.entries(journee.value?.modules ?? {}).map(([code, m]) => [code, m.payable]),
));
const maximum = computed(() => Math.min(journee.value?.payable ?? 0, situation.value?.maximum ?? 0));
/** La répartition retenue, sans les modules à zéro. */
const repartition = computed(() => Object.fromEntries(
    Object.entries(montants.value).map(([code, m]) => [code, Number(m) || 0]).filter(([, m]) => (m as number) > 0),
) as Record<string, number>);
const voyagePaye = computed(() => voyages.value.find((v) => v.uuid === voyageChoisi.value) ?? null);
const pret = computed(() => {
    const total = Number(montant.value) || 0;
    const parts = Object.entries(repartition.value);

    return total >= (situation.value?.minimum ?? 0) && total <= maximum.value
        && parts.reduce((somme, [, m]) => somme + m, 0) === total
        && parts.every(([code, m]) => m <= (code === 'ticket' && voyagePaye.value ? voyagePaye.value.payable : (payables.value[code] ?? 0)));
});

async function payer() {
    if (!journee.value || !pret.value || envoi.value) return;
    envoi.value = true;
    erreurSaisie.value = '';
    const reponse = await window.api.versement.payer({
        dateVente: journee.value.date, montant: Number(montant.value), moyen: moyen.value,
        montants: repartition.value, voyageUuid: repartition.value.ticket ? (voyagePaye.value?.uuid ?? null) : null,
    });
    envoi.value = false;
    if (!reponse.ok) {
        erreurSaisie.value = reponse.message;
        return;
    }
    journee.value = null;
    suivre(reponse.donnees as Paiement);
    void charger();
}

// ------------------------------------------------------------- paiement
const paiement = ref<Paiement | null>(null);
let minuterie: ReturnType<typeof setTimeout> | null = null;

function arreter() {
    if (minuterie) clearTimeout(minuterie);
    minuterie = null;
}

function suivre(p: Paiement) {
    arreter();
    paiement.value = p;
    if (p.statut === 'en_attente') minuterie = setTimeout(verifier, 5000);
}

async function verifier() {
    const courant = paiement.value;
    if (!courant) return;
    const reponse = await window.api.versement.statut(courant.uuid);
    // La fenêtre a pu être fermée pendant l'appel.
    if (paiement.value?.uuid !== courant.uuid) return;
    const recu = reponse.ok ? (reponse.donnees as Paiement) : courant;
    suivre(recu);
    if (recu.statut !== 'en_attente') void charger();
}

function fermer() {
    arreter();
    paiement.value = null;
    void charger();
}

async function abandonner(p: Paiement) {
    const reponse = await window.api.versement.abandonner(p.uuid);
    if (!reponse.ok) erreur.value = reponse.message;
    await charger();
}

const ouvrir = (url: string) => window.api.versement.ouvrir(url);

let horloge: ReturnType<typeof setInterval> | null = null;

onMounted(() => {
    void charger();
    horloge = setInterval(() => {
        if (dateLocale() !== jourAffiche) void charger();
    }, 60_000);
});
onBeforeUnmount(() => {
    arreter();
    if (horloge) clearInterval(horloge);
});
</script>

<template>
    <AppSidebarLayout titre="Versement">
        <div class="flex flex-col gap-6">
            <PageEntete titre="Versement" description="Versement de vos recettes du jour">
                <Button variant="outline" :disabled="chargement" @click="charger">
                    <RefreshCw :class="{ 'animate-spin': chargement }" /> Actualiser
                </Button>
            </PageEntete>

            <p v-if="erreur || situation?.indisponible" class="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 text-sm">
                {{ erreur || situation?.indisponible }}
            </p>
            <p v-else-if="situation?.nonEnvoyees" class="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-5 py-4 text-sm">
                {{ situation.nonEnvoyees }} opération(s) pas encore envoyée(s) à admin : les montants ci-dessous peuvent être incomplets.
            </p>

            <template v-if="situation && !situation.indisponible">
                <section v-for="p in situation.en_attente" :key="p.uuid" class="carte-douce flex flex-wrap items-center gap-4 rounded-[20px] border bg-card px-5 py-4">
                    <div class="flex-1">
                        <p class="font-medium">Paiement en attente — {{ fcfa(p.total) }}</p>
                        <p class="text-sm text-muted-foreground">Ventes du {{ jour(p.date_vente) }} · {{ situation.moyens[p.moyen] ?? p.moyen }}</p>
                    </div>
                    <Button variant="ghost" @click="abandonner(p)">Abandonner</Button>
                    <Button @click="suivre(p)">Reprendre le paiement</Button>
                </section>

                <div class="carte-douce flex flex-wrap items-baseline justify-between gap-2 rounded-[20px] border bg-card px-5 py-4">
                    <h2 class="m-0 text-lg font-medium">Total à verser aujourd'hui</h2>
                    <span class="text-3xl font-semibold tabular-nums">{{ fcfa(totalReste) }}</span>
                </div>

                <p v-if="!situation.journees.length" class="carte-douce rounded-[20px] border bg-card px-5 py-12 text-center text-sm text-muted-foreground">
                    Aucune vente sur ce poste aujourd'hui.
                </p>

                <section v-for="j in situation.journees" :key="j.date" class="carte-douce overflow-hidden rounded-[20px] border bg-card">
                    <div class="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
                        <h2 class="m-0 text-lg font-medium first-letter:uppercase">{{ jour(j.date) }}</h2>
                        <Button v-if="j.reste > 0" :disabled="synchronisation || enAttenteSur(j.date) || j.reste < situation.minimum" @click="verser">
                            <RefreshCw v-if="synchronisation" class="animate-spin" />
                            {{ synchronisation ? 'Synchronisation…' : `Verser ${fcfa(j.reste)}` }}
                        </Button>
                        <span v-else class="flex items-center gap-1.5 text-sm font-medium text-emerald-600">
                            <CircleCheck class="size-4" /> Tout est versé
                        </span>
                    </div>

                    <div v-if="j.payable < j.reste" class="border-b px-5 py-3 text-sm text-amber-600">
                        <p v-if="avis" class="m-0 font-medium">{{ avis }}</p>
                        <p v-if="situation.absentes?.motif" class="m-0">
                            {{ situation.absentes.nombre }} vente(s) de ce poste refusée(s) par admin ({{ fcfa(situation.absentes.montant) }}) :
                            « {{ situation.absentes.motif }} » Elles ne peuvent pas être versées tant que ce n'est pas réglé.
                        </p>
                        <p v-else-if="situation.absentes?.nombre" class="m-0">
                            {{ situation.absentes.nombre }} vente(s) pas encore envoyée(s) à admin ({{ fcfa(situation.absentes.montant) }}) : cliquez sur « Actualiser ».
                        </p>
                        <p v-else class="m-0">Des ventes ne sont pas encore arrivées chez admin : cliquez sur « Actualiser ».</p>
                    </div>

                    <dl v-if="j.ventes" class="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
                        <div v-for="module in MODULES" :key="module.code" class="bg-card px-5 py-3">
                            <dt class="text-sm text-muted-foreground">{{ module.libelle }}</dt>
                            <dd class="m-0 font-medium tabular-nums" :class="{ 'text-muted-foreground': !j.ventes[module.code] }">
                                {{ fcfa(j.ventes[module.code] ?? 0) }}
                            </dd>
                            <dd v-if="j.ventes[module.code]" class="m-0 text-xs text-muted-foreground">
                                {{ j.modules[module.code]?.reste ? `reste ${fcfa(j.modules[module.code].reste)}` : 'versé' }}
                            </dd>
                        </div>
                    </dl>

                    <dl class="grid gap-px border-t bg-border sm:grid-cols-3">
                        <div class="bg-card px-5 py-3">
                            <dt class="text-sm text-muted-foreground">Total vendu</dt>
                            <dd class="m-0 text-lg font-semibold tabular-nums">{{ fcfa(j.vendu) }}</dd>
                        </div>
                        <div class="bg-card px-5 py-3">
                            <dt class="text-sm text-muted-foreground">Déjà versé</dt>
                            <dd class="m-0 text-lg font-semibold tabular-nums">{{ fcfa(j.verse) }}</dd>
                        </div>
                        <div class="bg-card px-5 py-3">
                            <dt class="text-sm text-muted-foreground">Reste à verser</dt>
                            <dd class="m-0 text-lg font-semibold tabular-nums">{{ fcfa(j.reste) }}</dd>
                        </div>
                    </dl>

                    <ul v-if="j.versements?.length" class="m-0 list-none divide-y border-t p-0">
                        <li v-for="v in j.versements" :key="v.reference" class="flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-sm hover:bg-muted/40" @click="detail = v">
                            <button type="button" class="font-mono text-xs underline-offset-2 hover:underline" :aria-label="`Voir le détail du versement ${v.reference}`">{{ v.reference }}</button>
                            <span class="flex-1 text-muted-foreground">
                                {{ v.en_ligne ? 'Payé en ligne' : (MODES[v.mode] ?? v.mode) }}
                                <template v-if="detailModules(v)"> · {{ detailModules(v) }}</template>
                                · le {{ new Date(`${v.recu_le}T00:00:00`).toLocaleDateString('fr-FR') }}<template v-if="v.heure"> à {{ v.heure }}</template>
                            </span>
                            <span class="font-semibold tabular-nums">{{ fcfa(v.montant) }}</span>
                        </li>
                    </ul>
                </section>

            </template>
        </div>

        <Dialog :open="journee !== null" @update:open="(ouvert: boolean) => !ouvert && (journee = null)">
            <DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle>Versement</DialogTitle>
                    <DialogDescription v-if="journee">Ventes du {{ jour(journee.date) }}</DialogDescription>
                </DialogHeader>
                <form class="min-w-0 space-y-4" @submit.prevent="payer">
                    <div class="space-y-1.5">
                        <Label for="v-montant">Montant à verser (FCFA)</Label>
                        <Input id="v-montant" v-model="montant" type="number" step="1" :min="situation?.minimum" :max="maximum" :placeholder="`Reste ${fcfa(journee?.payable ?? 0)}`" required />
                    </div>
                    <RepartitionModules
                        v-if="journee"
                        v-model="montants"
                        v-model:voyage="voyageChoisi"
                        :montant="montant"
                        :vendus="journee.ventes"
                        :restes="payables"
                        :voyages="voyages"
                    />
                    <div class="space-y-1.5">
                        <Label>Mode de paiement</Label>
                        <Select v-model="moyen">
                            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem v-for="(libelle, code) in situation?.moyens" :key="code" :value="String(code)">{{ libelle }}</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <p v-if="erreurSaisie" class="text-sm text-destructive">{{ erreurSaisie }}</p>
                    <DialogFooter>
                        <Button type="button" variant="outline" @click="journee = null">Annuler</Button>
                        <Button type="submit" :disabled="envoi || !pret">{{ envoi ? 'Préparation…' : 'Payer' }}</Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>

        <DetailVersement :versement="detail" :voyage="libelleVoyage(detail?.voyage_uuid)" @fermer="detail = null" />

        <Dialog :open="paiement !== null" @update:open="(ouvert: boolean) => !ouvert && fermer()">
            <DialogContent class="text-center sm:max-w-sm">
                <template v-if="paiement?.statut === 'en_attente'">
                    <DialogHeader>
                        <DialogTitle class="text-center">Payer {{ fcfa(paiement.total) }}</DialogTitle>
                        <DialogDescription class="text-center">
                            Scannez ce code avec votre téléphone, puis validez le paiement.
                            <template v-if="paiement.frais > 0"> Frais compris : {{ fcfa(paiement.frais) }}.</template>
                        </DialogDescription>
                    </DialogHeader>
                    <div v-if="paiement.url" class="mx-auto rounded-2xl bg-white p-4">
                        <QrcodeVue :value="paiement.url" :size="200" level="M" render-as="svg" />
                    </div>
                    <p class="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                        <RefreshCw class="size-4 animate-spin" /> En attente de la confirmation…
                    </p>
                    <Button v-if="paiement.url" variant="outline" @click="ouvrir(paiement.url)">
                        <ExternalLink /> Ouvrir sur cet ordinateur
                    </Button>
                </template>
                <template v-else-if="paiement">
                    <CircleCheck v-if="paiement.statut === 'reussi'" class="mx-auto size-14 text-emerald-600" />
                    <CircleX v-else class="mx-auto size-14 text-destructive" />
                    <DialogHeader>
                        <DialogTitle class="text-center">{{ paiement.statut === 'reussi' ? 'Versement enregistré' : 'Paiement non abouti' }}</DialogTitle>
                        <DialogDescription class="text-center">
                            {{ paiement.statut === 'reussi' ? `${fcfa(paiement.montant)} · ${paiement.versement}` : paiement.motif }}
                        </DialogDescription>
                    </DialogHeader>
                    <Button @click="fermer">Fermer</Button>
                </template>
            </DialogContent>
        </Dialog>
    </AppSidebarLayout>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { BriefcaseBusiness, ClipboardList, FileText, Package, Plus, Printer, Tag } from '@lucide/vue';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import CarteKpi from '@/Components/CarteKpi.vue';
import Icone from '@/Components/Icone.vue';
import { useLiensProfonds } from '@/composables/useLiensProfonds';
import BagageForm from '@/Components/bagage/BagageForm.vue';
import BagageRecu from '@/Components/bagage/BagageRecu.vue';
import FinDeCaisseSimpleRecu from '@/Components/FinDeCaisseSimpleRecu.vue';
import GestionLotsDialog from '@/Components/lots/GestionLotsDialog.vue';
import ExporterVentesButton from '@/Components/ExporterVentesButton.vue';
import RecupererVentesButton from '@/Components/RecupererVentesButton.vue';
import { Button } from '@/Components/ui/button';
import { Input } from '@/Components/ui/input';
import { Spinner } from '@/Components/ui/spinner';
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/Components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/Components/ui/select';
import { useCompteurAnime } from '@/composables/useCompteurAnime';
import { choisirSalutation } from '@/composables/useSalutation';
import { useDateCaisseFiltre } from '@/composables/useDateCaisseFiltre';
import { useConfigStore } from '@/Stores/config';
import { hauteurZoneImpressionMm } from '@/lib/impression';
import { construireLienSuiviDepuisPoste } from '@/lib/suiviPublic';
import { useSessionStore } from '@/Stores/session';
import PaiementMobile from '@/Components/vente/PaiementMobile.vue';
import { libelleModePaiement } from '@/types/paiement';
import type { BagageDuJour } from '@/types/bagage';
import { creerProtectionChargement, insererEnTeteSansDoublon } from '@/lib/listeTransactions';
import { sommeMontants } from '@/lib/montant';

const config = useConfigStore();
const session = useSessionStore();

type RapportBagageDestination = { destination_id: number | null; destination: string; nombre_bagages: number; montant_total: number; valeur_totale: number };
type RapportFinDeCaisseBagage = {
    date: string;
    destinations: RapportBagageDestination[];
    nombre_bagages: number;
    montant_total: number;
    valeur_totale: number;
    avec_ticket: number;
    sans_ticket: number;
    mobile_money_total?: number;
    agents: string[];
};

// Les agents ne voient que leurs propres opérations ; admin et chef de gare
// voient tout (même règle que la vente de tickets).
const userIdFiltre = computed(() => ['super_admin', 'admin', 'chef_gare'].includes(session.role) ? null : session.userId);

const { dateFiltre, aujourdhui, actualiserJourDeCaisse } = useDateCaisseFiltre();

const bagages = ref<BagageDuJour[]>([]);
const protectionChargementBagages = creerProtectionChargement();
const recherche = ref('');
// Filtre local : n° bagage, n° ticket, nom/prénoms ou téléphone du client.
const bagagesAffiches = computed(() => {
    const t = recherche.value.trim().toLowerCase();
    if (!t) return bagages.value;
    return bagages.value.filter((b) =>
        (b.numero_bagage ?? '').toLowerCase().includes(t) ||
        (b.numero_ticket ?? '').toLowerCase().includes(t) ||
        (b.client ?? '').toLowerCase().includes(t) ||
        (b.client_telephone ?? '').toLowerCase().includes(t),
    );
});
const totalDuJour = computed(() => sommeMontants(bagages.value, (b) => b.montant));
const valeurDuJour = computed(() => sommeMontants(bagages.value, (b) => b.valeur));

const dialogOuvert = ref(false);
const bagageForm = ref<InstanceType<typeof BagageForm> | null>(null);

// Payé en ligne : déjà chez la gare, pas dans la caisse.
const mobileMoneyDuJour = computed(() => sommeMontants(bagages.value, (x) => (x.mode_paiement === 'mobile_money' ? x.montant : 0)));

const paiements = ref<InstanceType<typeof PaiementMobile> | null>(null);
const aImprimer = ref<string | null>(null);

// La fenêtre de saisie fermée, la liste d'attente reprend ce qui s'y est lancé.
watch(dialogOuvert, (ouvert) => {
    if (!ouvert) paiements.value?.recharger();
});

/** Paiement vérifié : la fenêtre de saisie, qui sait imprimer, sort le reçu. */
function imprimerPaye(uuid: string) {
    aImprimer.value = uuid;
    dialogOuvert.value = true;
}

async function charger() {
    const revision = protectionChargementBagages.commencer();
    if (!session.agenceId) {
        if (protectionChargementBagages.estCourant(revision)) bagages.value = [];
        return;
    }
    const donnees = (await window.api.bagage.duJour(session.agenceId, dateFiltre.value, userIdFiltre.value)) as BagageDuJour[];
    if (protectionChargementBagages.estCourant(revision)) bagages.value = donnees;
}

function ouvrir() {
    bagageForm.value?.resetTout();
    dialogOuvert.value = true;
}

function onEnregistre(bagage: BagageDuJour) {
    actualiserJourDeCaisse();
    if (dateFiltre.value === aujourdhui()) {
        protectionChargementBagages.invalider();
        bagages.value = insererEnTeteSansDoublon(bagages.value, bagage);
    }
}

watch(dateFiltre, charger);
useLiensProfonds({
    charger,
    nouveau: ouvrir,
    finDeCaisse: () => ouvrirFinDeCaisse(),
    voir: (uuid) => { const b = bagages.value.find((x) => x.uuid === uuid); if (b) return ouvrirDetails(b); },
});

const finDeCaisseOuvert = ref(false);
const rapportFinDeCaisse = ref<RapportFinDeCaisseBagage | null>(null);
const erreurImpression = ref('');
const impressionEnCours = ref(false);
const salutationFinDeCaisse = ref('');
const { valeur: totalAnime, animerVers: animerTotal } = useCompteurAnime();
const lignesRapportFinDeCaisse = computed(() => rapportFinDeCaisse.value?.destinations.map((destination) => ({
    id: destination.destination_id,
    libelle: destination.destination,
    nombre: destination.nombre_bagages,
    montant_total: destination.montant_total,
    complement: destination.valeur_totale ? `Valeur déclarée : ${formatMontant(destination.valeur_totale)}` : undefined,
})) ?? []);
const detailsRapportFinDeCaisse = computed(() => {
    const r = rapportFinDeCaisse.value;
    if (!r) return [];
    const enLigne = r.mobile_money_total ?? 0;
    return [
        { libelle: 'Dont espèces', valeur: formatMontant(r.montant_total - enLigne) },
        { libelle: 'Dont mobile money', valeur: formatMontant(enLigne) },
        { libelle: 'Avec ticket', valeur: String(r.avec_ticket) },
        { libelle: 'Sans ticket', valeur: String(r.sans_ticket) },
        { libelle: 'Valeur déclarée', valeur: formatMontant(r.valeur_totale) },
    ];
});

// Fin de caisse ciblée : 0 = tous les voyages, sinon l'id du voyage choisi.
interface VoyageFinDeCaisse { voyage_id: number; itineraire: string; heure_depart: string; numero_depart: number; places_total: number; places_vendues: number }
const voyagesFinDeCaisse = ref<VoyageFinDeCaisse[]>([]);
const voyageFinDeCaisseId = ref(0);
const voyageFinDeCaisseChoisi = computed(() => voyagesFinDeCaisse.value.find((v) => v.voyage_id === voyageFinDeCaisseId.value) ?? null);
const voyageFinDeCaisseLibelle = computed(() => {
    const v = voyageFinDeCaisseChoisi.value;
    return v ? `${v.itineraire} — ${v.heure_depart} · Départ ${v.numero_depart}` : '';
});

async function chargerRapportFinDeCaisse() {
    if (!session.agenceId) return;
    rapportFinDeCaisse.value = (await window.api.bagage.finDeCaisse(
        session.agenceId,
        dateFiltre.value,
        voyageFinDeCaisseId.value || null,
        userIdFiltre.value,
    )) as RapportFinDeCaisseBagage;
    animerTotal(rapportFinDeCaisse.value.montant_total);
}

async function ouvrirFinDeCaisse() {
    if (!session.agenceId) return;
    voyageFinDeCaisseId.value = 0;
    salutationFinDeCaisse.value = choisirSalutation();
    rapportFinDeCaisse.value = null;
    // Le dialog s'ouvre avant le chargement : l'animation du total ne se
    // voit que si elle tourne pendant que le dialog est déjà affiché.
    finDeCaisseOuvert.value = true;
    voyagesFinDeCaisse.value = (await window.api.vente.voyagesFinDeCaisse(session.agenceId, dateFiltre.value)) as VoyageFinDeCaisse[];
    await chargerRapportFinDeCaisse();
}

watch(voyageFinDeCaisseId, chargerRapportFinDeCaisse);

async function imprimerFinDeCaisse() {
    erreurImpression.value = '';
    impressionEnCours.value = true;
    await nextTick();
    try {
        const impression = await window.api.impression.imprimerRecu();
        if (!impression.ok) {
            erreurImpression.value = impression.erreur ?? "L'impression n'a pas pu être lancée.";
        }
    } finally {
        impressionEnCours.value = false;
    }
}

// Détails d'un bagage au clic sur une ligne, avec réimpression reçu/talon.
interface DetailsBagage {
    uuid: string;
    numero_bagage: string;
    numero_ticket: string | null;
    numero_place: number | null;
    destination: string | null;
    voyage: string | null;
    client: string | null;
    client_telephone: string | null;
    description: string | null;
    valeur: number | null;
    montant: number;
    agence: string | null;
    agence_telephone: string | null;
    agent: string | null;
    created_at: string;
}
const detailsOuvert = ref(false);
const bagageDetails = ref<DetailsBagage | null>(null);
const lotsOuvert = ref(false);
const erreurReimpression = ref('');
const modeReimpression = ref<'recu' | 'talon'>('recu');
const suiviUrlReimpression = ref<string | null>(null);

function formatDateHeure(iso: string) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? iso
        : d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

const recuReimpression = computed(() => {
    const b = bagageDetails.value;
    if (!b) return null;
    return {
        uuid: b.uuid,
        numero_bagage: b.numero_bagage,
        numero_ticket: b.numero_ticket,
        numero_place: b.numero_place,
        reference: b.numero_ticket ? `Ticket ${b.numero_ticket}` : 'Sans ticket',
        destination: b.destination,
        voyage: b.voyage,
        client: b.client,
        client_telephone: b.client_telephone,
        valeur: b.valeur,
        montant: b.montant,
        description: b.description,
        agence: b.agence,
        agence_telephone: b.agence_telephone,
        agent: b.agent,
        created_at: formatDateHeure(b.created_at),
        suivi_url: suiviUrlReimpression.value,
        compagnie: config.compagnie,
    };
});

async function ouvrirDetails(b: BagageDuJour) {
    erreurReimpression.value = '';
    bagageDetails.value = (await window.api.bagage.details(b.uuid)) as DetailsBagage | null;
    suiviUrlReimpression.value = bagageDetails.value
        ? await construireLienSuiviDepuisPoste('bagage', bagageDetails.value.numero_bagage, bagageDetails.value.uuid)
        : null;
    detailsOuvert.value = bagageDetails.value !== null;
}

async function reimprimer(mode: 'recu' | 'talon') {
    erreurReimpression.value = '';
    modeReimpression.value = mode;
    await nextTick();
    const impression = await window.api.impression.imprimerRecu(hauteurZoneImpressionMm());
    if (!impression.ok) {
        erreurReimpression.value = impression.erreur ?? "L'impression n'a pas pu être lancée.";
    }
}

const nombreFr = (n: number) => Math.round(n).toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
// Valeur déclarée en abrégé (« 230k ») dès 100 000, comme dans la maquette.
const valeurCourte = (n: number) => (n >= 100_000 ? `${Math.round(n / 1000).toLocaleString('fr-FR')}k` : nombreFr(n));
const formatMontant = (m: number) => new Intl.NumberFormat('fr-FR').format(m) + ' FCFA';
</script>

<template>
    <AppSidebarLayout titre="Bagages">
        <div class="flex flex-col gap-6">
            <div class="flex flex-wrap items-end gap-5 pt-4">
                <div class="flex flex-[1_0_auto] flex-col gap-2">
                    <h1 class="m-0 text-5xl font-normal leading-none tracking-[-0.025em]">Bagages</h1>
                    <span class="text-[15px] text-muted-foreground">Enregistrer et suivre les bagages</span>
                </div>

                <!-- flex-wrap : sur les petits écrans (postes de bureau), les
                     boutons passent à la ligne au lieu de déborder du cadre. -->
                <div class="flex flex-wrap items-center gap-2">
                    <Input v-model="dateFiltre" type="date" class="w-44 text-sm" />
                    <RecupererVentesButton section="bagage" :date="dateFiltre" @recupere="charger" />
                    <ExporterVentesButton module="bagages" :date="dateFiltre" :user-id="userIdFiltre" />
                    <Button variant="outline" :disabled="!session.agenceId || !session.userId" @click="lotsOuvert = true">
                        <Icone nom="description" :taille="19" />
                        Bordereaux
                    </Button>
                    <Button variant="outline" :disabled="!session.agenceId" @click="ouvrirFinDeCaisse">
                        <Icone nom="point_of_sale" :taille="19" />
                        Fin de caisse
                    </Button>
                    <Button class="px-[18px] font-semibold" :disabled="!session.agenceId" @click="ouvrir">
                        <Icone nom="add" :taille="20" />
                        Enregistrer un bagage
                    </Button>
                </div>
            </div>

            <section class="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                <CarteKpi compacte libelle="Bagages" :note="dateFiltre === aujourdhui() ? &quot;aujourd'hui&quot; : dateFiltre" :valeur="String(bagages.length).padStart(2, '0')" />
                <CarteKpi compacte libelle="Montant encaissé" :valeur="nombreFr(totalDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Valeur déclarée" note="non encaissée" :valeur="valeurCourte(valeurDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Espèces" note="payé à la caisse" :valeur="nombreFr(totalDuJour - mobileMoneyDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Mobile money" note="payé en ligne" :valeur="nombreFr(mobileMoneyDuJour)" unite="FCFA" />
            </section>

            <PaiementMobile
                v-if="session.userId && !dialogOuvert"
                ref="paiements"
                liste
                module="bagage"
                :user-id="session.userId"
                :impression-en-cours="false"
                @imprimer="imprimerPaye"
            />

            <div class="overflow-hidden rounded-[20px] border carte-douce bg-card" style="border-color: oklch(0.9 0 0)">
                <div class="border-b px-5 py-4" style="border-color: oklch(0.93 0 0)">
                    <label class="flex h-[42px] max-w-[440px] items-center gap-2.5 rounded-full border bg-card px-3.5" style="border-color: oklch(0.9 0 0)">
                        <Icone nom="search" :taille="19" class="text-muted-foreground" />
                        <input v-model="recherche" class="min-w-0 flex-1 border-none bg-transparent text-sm outline-none" placeholder="N° bagage, n° ticket, client, téléphone…">
                    </label>
                </div>

                <div class="overflow-x-auto">
                    <div class="min-w-[880px]">
                        <div class="grid gap-4 px-5 py-3 text-xs uppercase tracking-[0.06em] text-muted-foreground" style="grid-template-columns: 100px 1.4fr 1fr 1fr 110px 110px 90px">
                            <span>N° bagage</span><span>Client</span><span>Destination</span><span>Description</span><span class="text-right">Montant</span><span>Paiement</span><span>Statut</span>
                        </div>
                        <div
                            v-for="b in bagagesAffiches"
                            :key="b.uuid"
                            class="grid cursor-pointer items-center gap-4 border-t px-5 py-3.5 text-sm hover:bg-muted/50"
                            style="grid-template-columns: 100px 1.4fr 1fr 1fr 110px 110px 90px; border-color: oklch(0.93 0 0)"
                            title="Voir les détails"
                            @click="ouvrirDetails(b)"
                        >
                            <span class="font-mono text-[13px]">{{ b.numero_bagage }}</span>
                            <span class="flex min-w-0 flex-col gap-0.5">
                                <span class="truncate font-medium">{{ b.client ?? 'Sans nom' }}</span>
                                <span class="truncate text-[12.5px] text-muted-foreground">{{ [b.heure.slice(0, 5), b.client_telephone, b.numero_ticket ? `Ticket ${b.numero_ticket}` : 'Sans ticket'].filter(Boolean).join(' · ') }}</span>
                            </span>
                            <span class="truncate">{{ b.destination ?? '—' }}</span>
                            <span class="truncate">{{ b.description ?? '—' }}</span>
                            <span class="text-right font-mono text-[13px]">{{ nombreFr(b.montant) }} F</span>
                            <span class="truncate text-[13px]">{{ libelleModePaiement(b.mode_paiement) }}</span>
                            <span><span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px]"><span class="size-1.5 rounded-full" style="background: var(--etat-ok)" />Payé</span></span>
                        </div>
                        <div v-if="bagagesAffiches.length === 0" class="px-5 py-12 text-center text-sm text-muted-foreground">{{ recherche ? 'Aucun bagage pour cette recherche.' : 'Aucun bagage pour cette date.' }}</div>
                    </div>
                </div>
            </div>
        </div>

        <Dialog v-model:open="dialogOuvert">
            <DialogContent class="flex h-[90vh] w-[92vw] max-w-4xl flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl">
                <DialogHeader class="shrink-0 border-b bg-background px-6 py-4">
                    <DialogTitle class="flex items-center gap-2"><Package class="size-5" /> Enregistrer un bagage</DialogTitle>
                </DialogHeader>
                <BagageForm ref="bagageForm" :a-imprimer="aImprimer" @imprime="aImprimer = null" @enregistre="onEnregistre" @fermer="dialogOuvert = false" />
            </DialogContent>
        </Dialog>

        <Dialog v-model:open="finDeCaisseOuvert">
            <DialogContent class="max-h-[92vh] w-[92vw] max-w-lg overflow-y-auto sm:max-w-lg">
                <DialogHeader>
                    <DialogTitle class="flex items-center gap-2"><ClipboardList class="size-5" /> Fin de caisse — {{ dateFiltre }}</DialogTitle>
                </DialogHeader>
                <p class="text-sm text-muted-foreground">{{ salutationFinDeCaisse }}, {{ session.nom }} . Voici le récapitulatif.</p>
                <Select v-model="voyageFinDeCaisseId">
                    <SelectTrigger class="w-full max-w-full [&>span]:truncate"><SelectValue placeholder="Tous les voyages" /></SelectTrigger>
                    <SelectContent class="max-w-[var(--reka-select-trigger-width)]">
                        <SelectItem :value="0">Tous les voyages</SelectItem>
                        <SelectItem v-for="v in voyagesFinDeCaisse" :key="v.voyage_id" :value="v.voyage_id" class="*:[span]:last:block *:[span]:last:truncate">
                            {{ v.itineraire }} — {{ v.heure_depart }} · {{ v.places_vendues }}/{{ v.places_total }}
                        </SelectItem>
                    </SelectContent>
                </Select>

                <div v-if="rapportFinDeCaisse" class="space-y-2 text-sm">
                    <div v-for="destination in rapportFinDeCaisse.destinations" :key="destination.destination_id ?? destination.destination" class="flex items-center justify-between rounded-md border px-3 py-2">
                        <div>
                            <p class="font-medium">{{ destination.destination }}</p>
                            <p class="text-xs text-muted-foreground">
                                {{ destination.nombre_bagages }} bagage(s)
                                <span v-if="destination.valeur_totale"> · valeur déclarée {{ formatMontant(destination.valeur_totale) }}</span>
                            </p>
                        </div>
                        <span class="font-semibold">{{ formatMontant(destination.montant_total) }}</span>
                    </div>
                    <p v-if="rapportFinDeCaisse.destinations.length === 0" class="text-sm text-muted-foreground">
                        {{ voyageFinDeCaisseId ? 'Aucun bagage pour ce voyage à cette date.' : 'Aucun bagage pour cette date.' }}
                    </p>
                    <div class="space-y-1 border-t pt-2">
                        <div class="flex items-start justify-between gap-4 text-muted-foreground">
                            <span class="shrink-0">Agent(s)</span>
                            <span class="text-right font-medium text-foreground">{{ rapportFinDeCaisse.agents.join(', ') || '—' }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Avec ticket</span><span>{{ rapportFinDeCaisse.avec_ticket }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Sans ticket</span><span>{{ rapportFinDeCaisse.sans_ticket }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Valeur déclarée totale</span><span>{{ formatMontant(rapportFinDeCaisse.valeur_totale) }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Dont espèces</span><span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.montant_total - (rapportFinDeCaisse.mobile_money_total ?? 0)) }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Dont mobile money</span><span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.mobile_money_total ?? 0) }}</span>
                        </div>
                        <div class="flex items-center justify-between font-semibold">
                            <span>{{ rapportFinDeCaisse.nombre_bagages }} bagage(s) au total</span>
                            <span class="text-lg">{{ formatMontant(totalAnime) }}</span>
                        </div>
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" @click="finDeCaisseOuvert = false">Fermer</Button>
                    <Button :disabled="impressionEnCours" @click="imprimerFinDeCaisse">
                        <Spinner v-if="impressionEnCours" />
                        <Printer v-else />
                        {{ impressionEnCours ? 'Impression…' : 'Imprimer' }}
                    </Button>
                </DialogFooter>
                <p v-if="erreurImpression" class="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {{ erreurImpression }}
                </p>
            </DialogContent>
        </Dialog>

        <!-- Détails d'un bagage : réimpression du talon. -->
        <Dialog v-model:open="detailsOuvert">
            <DialogContent class="w-[92vw] max-w-2xl sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle class="flex items-center gap-2"><Package class="size-5" /> Bagage {{ bagageDetails?.numero_bagage }}</DialogTitle>
                </DialogHeader>
                <div v-if="bagageDetails" class="space-y-4">
                    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div class="rounded-[20px] border carte-douce p-4">
                            <p class="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Client</p>
                            <p class="text-base font-semibold">{{ bagageDetails.client ?? 'Client anonyme' }}</p>
                            <p v-if="bagageDetails.client_telephone" class="text-sm text-muted-foreground">{{ bagageDetails.client_telephone }}</p>
                            <p class="mt-2 text-sm">
                                <span class="text-muted-foreground">Ticket lié : </span>
                                <span class="font-medium">{{ bagageDetails.numero_ticket ?? 'Sans ticket' }}</span>
                                <span v-if="bagageDetails.numero_place" class="font-medium"> · Place {{ bagageDetails.numero_place }}</span>
                            </p>
                        </div>
                        <div class="rounded-[20px] border carte-douce p-4">
                            <p class="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Trajet</p>
                            <p class="text-base font-semibold">{{ bagageDetails.destination ?? 'Destination non renseignée' }}</p>
                            <p class="text-sm text-muted-foreground">{{ bagageDetails.voyage ? `Voyage du ${bagageDetails.voyage}` : 'Aucun voyage précis' }}</p>
                        </div>
                    </div>

                    <div class="rounded-[20px] border carte-douce p-4">
                        <p class="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Bagage</p>
                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                            <div>
                                <p class="text-sm text-muted-foreground">Contenu</p>
                                <p class="font-medium">{{ bagageDetails.description ?? '—' }}</p>
                            </div>
                            <div>
                                <p class="text-sm text-muted-foreground">Valeur déclarée</p>
                                <p class="font-medium">{{ bagageDetails.valeur !== null ? formatMontant(bagageDetails.valeur) : '—' }}</p>
                            </div>
                            <div>
                                <p class="text-sm text-muted-foreground">Enregistré le</p>
                                <p class="font-medium">{{ formatDateHeure(bagageDetails.created_at) }}</p>
                                <p v-if="bagageDetails.agent" class="text-sm text-muted-foreground">par {{ bagageDetails.agent }}</p>
                            </div>
                        </div>
                    </div>

                    <div class="flex items-center justify-between rounded-[20px] border carte-douce bg-muted/30 px-4 py-3">
                        <span class="font-medium">Montant payé</span>
                        <span class="text-2xl font-bold">{{ formatMontant(bagageDetails.montant) }}</span>
                    </div>
                </div>
                <p v-if="erreurReimpression" class="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {{ erreurReimpression }}
                </p>
                <DialogFooter class="gap-2">
                    <Button variant="outline" @click="detailsOuvert = false">Fermer</Button>
                    <Button @click="reimprimer('talon')"><Printer /> Réimprimer talon</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>

        <GestionLotsDialog
            v-model:open="lotsOuvert"
            type="bagage"
            :date="dateFiltre"
            :agence-id="session.agenceId"
            :user-id="session.userId"
        />

        <div class="zone-impression hidden print:block">
            <FinDeCaisseSimpleRecu
                v-if="finDeCaisseOuvert && rapportFinDeCaisse"
                titre="FIN DE CAISSE — BAGAGES"
                :agence="config.agence ? `${config.agence.nom} — ${config.agence.ville_nom}` : ''"
                :caissier="session.nom"
                :date="rapportFinDeCaisse.date"
                libelle-compteur="Nombre de bagages"
                :nombre="rapportFinDeCaisse.nombre_bagages"
                :montant-total="rapportFinDeCaisse.montant_total"
                :voyage="voyageFinDeCaisseLibelle"
                :agents="rapportFinDeCaisse.agents"
                :lignes="lignesRapportFinDeCaisse"
                :details="detailsRapportFinDeCaisse"
            />
            <BagageRecu v-if="detailsOuvert && recuReimpression" :recu="recuReimpression" :mode="modeReimpression" />
        </div>
    </AppSidebarLayout>
</template>

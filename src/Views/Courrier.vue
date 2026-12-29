<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { BriefcaseBusiness, ClipboardList, FileText, Mail, Package, Plus, Printer, Send } from '@lucide/vue';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import CarteKpi from '@/Components/CarteKpi.vue';
import Icone from '@/Components/Icone.vue';
import PageEntete from '@/Components/PageEntete.vue';
import { useLiensProfonds } from '@/composables/useLiensProfonds';
import CourrierForm from '@/Components/courrier/CourrierForm.vue';
import CourrierRecu from '@/Components/courrier/CourrierRecu.vue';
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
import type { CourrierDuJour } from '@/types/courrier';
import { creerProtectionChargement, insererEnTeteSansDoublon } from '@/lib/listeTransactions';
import { nombreFr, sommeMontants } from '@/lib/montant';

const config = useConfigStore();
const session = useSessionStore();

type RapportCourrierDestination = { destination_id: number | null; destination: string; nombre_courriers: number; nombre_colis: number; montant_total: number; valeur_colis: number };
type RapportFinDeCaisseCourrier = {
    date: string;
    destinations: RapportCourrierDestination[];
    nombre_courriers: number;
    nombre_colis: number;
    montant_total: number;
    valeur_colis: number;
    mobile_money_total?: number;
    agents: string[];
};

// Les agents ne voient que leurs propres opérations ; admin et chef de gare
// voient tout (même règle que la vente de tickets).
const userIdFiltre = computed(() => ['super_admin', 'admin', 'chef_gare'].includes(session.role) ? null : session.userId);

const { dateFiltre, aujourdhui, actualiserJourDeCaisse } = useDateCaisseFiltre();

const courriers = ref<CourrierDuJour[]>([]);
const protectionChargementCourriers = creerProtectionChargement();
const recherche = ref('');
// Filtre local : n° courrier, destinataire ou expéditeur (nom/prénoms/téléphone).
const courriersAffiches = computed(() => {
    const t = recherche.value.trim().toLowerCase();
    if (!t) return courriers.value;
    return courriers.value.filter((c) =>
        (c.numero_courrier ?? '').toLowerCase().includes(t) ||
        (c.destinataire ?? '').toLowerCase().includes(t) ||
        (c.destinataire_telephone ?? '').toLowerCase().includes(t) ||
        (c.expediteur ?? '').toLowerCase().includes(t) ||
        (c.expediteur_telephone ?? '').toLowerCase().includes(t),
    );
});
const totalDuJour = computed(() => sommeMontants(courriers.value, (c) => c.montant_total));
const valeurDuJour = computed(() => sommeMontants(courriers.value, (c) => c.montant_colis));

const dialogOuvert = ref(false);
const courrierForm = ref<InstanceType<typeof CourrierForm> | null>(null);

// Payé en ligne : déjà chez la gare, pas dans la caisse.
const mobileMoneyDuJour = computed(() => sommeMontants(courriers.value, (x) => (x.mode_paiement === 'mobile_money' ? x.montant_total : 0)));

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
    const revision = protectionChargementCourriers.commencer();
    if (!session.agenceId) {
        if (protectionChargementCourriers.estCourant(revision)) courriers.value = [];
        return;
    }
    const donnees = (await window.api.courrier.duJour(session.agenceId, dateFiltre.value, userIdFiltre.value)) as CourrierDuJour[];
    if (protectionChargementCourriers.estCourant(revision)) courriers.value = donnees;
}

function ouvrir() {
    courrierForm.value?.resetTout();
    dialogOuvert.value = true;
}

function onEnregistre(courrier: CourrierDuJour) {
    actualiserJourDeCaisse();
    if (dateFiltre.value === aujourdhui()) {
        protectionChargementCourriers.invalider();
        courriers.value = insererEnTeteSansDoublon(courriers.value, courrier);
    }
}

watch(dateFiltre, charger);
useLiensProfonds({
    charger,
    nouveau: ouvrir,
    finDeCaisse: () => ouvrirFinDeCaisse(),
    voir: (uuid) => { const c = courriers.value.find((x) => x.uuid === uuid); if (c) return ouvrirDetails(c); },
});

const finDeCaisseOuvert = ref(false);
const rapportFinDeCaisse = ref<RapportFinDeCaisseCourrier | null>(null);
const erreurImpression = ref('');
const impressionEnCours = ref(false);
const salutationFinDeCaisse = ref('');
const { valeur: totalAnime, animerVers: animerTotal } = useCompteurAnime();
const lignesRapportFinDeCaisse = computed(() => rapportFinDeCaisse.value?.destinations.map((destination) => ({
    id: destination.destination_id,
    libelle: destination.destination,
    nombre: destination.nombre_courriers,
    montant_total: destination.montant_total,
    complement: `${destination.nombre_colis} colis · valeur ${formatMontant(destination.valeur_colis)}`,
})) ?? []);
const detailsRapportFinDeCaisse = computed(() => {
    const r = rapportFinDeCaisse.value;
    if (!r) return [];
    const enLigne = r.mobile_money_total ?? 0;
    return [
        { libelle: 'Dont espèces', valeur: formatMontant(r.montant_total - enLigne) },
        { libelle: 'Dont mobile money', valeur: formatMontant(enLigne) },
        { libelle: 'Nombre de colis', valeur: String(r.nombre_colis) },
        { libelle: 'Valeur des colis', valeur: formatMontant(r.valeur_colis) },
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
    rapportFinDeCaisse.value = (await window.api.courrier.finDeCaisse(
        session.agenceId,
        dateFiltre.value,
        voyageFinDeCaisseId.value || null,
        userIdFiltre.value,
    )) as RapportFinDeCaisseCourrier;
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

// Détails d'un courrier au clic sur une ligne, avec réimpression reçu/étiquette.
interface DetailsCourrier {
    uuid: string;
    numero_courrier: string;
    destination: string;
    agence_arrivee: string | null;
    agence_arrivee_telephone: string | null;
    voyage: string | null;
    expediteur_nom: string;
    expediteur_telephone: string;
    destinataire_nom: string;
    destinataire_telephone: string;
    prix_expedition: number;
    montant_colis: number;
    montant_total: number;
    agence_depart: string | null;
    agence_depart_telephone: string | null;
    agent: string | null;
    created_at: string;
    colis: { nom: string; type: string; quantite: number; montant: number }[];
}
const typeColisLabel: Record<string, string> = {
    petit: 'Petit',
    gros: 'Gros',
    objet_valeur: 'Objet de valeur',
    autre: 'Autre',
};
const detailsOuvert = ref(false);
const courrierDetails = ref<DetailsCourrier | null>(null);
const lotsOuvert = ref(false);
const erreurReimpression = ref('');
const partieReimpression = ref<'tout' | 'recu' | 'etiquette'>('tout');
const suiviUrlReimpression = ref<string | null>(null);

function formatDateHeure(iso: string) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
        ? iso
        : d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

const recuReimpression = computed(() => {
    const c = courrierDetails.value;
    if (!c) return null;
    return {
        uuid: c.uuid,
        numero_courrier: c.numero_courrier,
        destination: c.destination,
        agence_arrivee: c.agence_arrivee,
        agence_arrivee_telephone: c.agence_arrivee_telephone,
        voyage: c.voyage,
        expediteur: `${c.expediteur_nom} (${c.expediteur_telephone})`.trim(),
        expediteur_nom: c.expediteur_nom,
        expediteur_telephone: c.expediteur_telephone,
        destinataire: `${c.destinataire_nom} (${c.destinataire_telephone})`.trim(),
        destinataire_nom: c.destinataire_nom,
        destinataire_telephone: c.destinataire_telephone,
        colis: c.colis.map((ligne) => ({ ...ligne, type: typeColisLabel[ligne.type] ?? ligne.type })),
        prix_expedition: c.prix_expedition,
        montant_colis: c.montant_colis,
        montant_total: c.montant_total,
        agence_depart: c.agence_depart,
        agence_depart_telephone: c.agence_depart_telephone,
        agent: c.agent,
        created_at: formatDateHeure(c.created_at),
        suivi_url: suiviUrlReimpression.value,
        compagnie: config.compagnie,
    };
});

async function ouvrirDetails(c: CourrierDuJour) {
    erreurReimpression.value = '';
    courrierDetails.value = (await window.api.courrier.details(c.uuid)) as DetailsCourrier | null;
    suiviUrlReimpression.value = courrierDetails.value
        ? await construireLienSuiviDepuisPoste('courrier', courrierDetails.value.numero_courrier, courrierDetails.value.uuid)
        : null;
    detailsOuvert.value = courrierDetails.value !== null;
}

async function reimprimer(partie: 'recu' | 'etiquette') {
    erreurReimpression.value = '';
    partieReimpression.value = partie;
    try {
        await nextTick();
        const impression = await window.api.impression.imprimerRecu(hauteurZoneImpressionMm());
        if (!impression.ok) {
            erreurReimpression.value = impression.erreur ?? "L'impression n'a pas pu être lancée.";
        }
    } finally {
        partieReimpression.value = 'tout';
    }
}

const formatMontant = (m: number) => new Intl.NumberFormat('fr-FR').format(m) + ' FCFA';
</script>

<template>
    <AppSidebarLayout titre="Courrier">
        <div class="flex flex-col gap-6">
            <PageEntete titre="Courrier" description="Suivre les courriers du jour et en envoyer de nouveaux">
                <Input v-model="dateFiltre" type="date" class="w-44 text-sm" />
                <RecupererVentesButton section="courrier" :date="dateFiltre" @recupere="charger" />
                <ExporterVentesButton module="courriers" :date="dateFiltre" :user-id="userIdFiltre" />
                <Button variant="outline" :disabled="!session.agenceId || !session.userId" @click="lotsOuvert = true"><Icone nom="description" :taille="19" />Bordereaux</Button>
                <Button variant="outline" :disabled="!session.agenceId" @click="ouvrirFinDeCaisse"><Icone nom="point_of_sale" :taille="19" />Fin de caisse</Button>
                <Button class="px-[18px] font-semibold" :disabled="!session.agenceId" @click="ouvrir"><Icone nom="add" :taille="20" />Envoyer un courrier</Button>
            </PageEntete>

            <section class="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                <CarteKpi compacte libelle="Courriers" :note="dateFiltre === aujourdhui() ? &quot;aujourd'hui&quot; : dateFiltre" :valeur="String(courriers.length).padStart(2, '0')" />
                <CarteKpi compacte libelle="Frais encaissés" note="frais d'expédition" :valeur="nombreFr(totalDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Valeur des colis" note="non encaissée" :valeur="nombreFr(valeurDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Espèces" note="payé à la caisse" :valeur="nombreFr(totalDuJour - mobileMoneyDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Mobile money" note="payé en ligne" :valeur="nombreFr(mobileMoneyDuJour)" unite="FCFA" />
            </section>

            <PaiementMobile
                v-if="session.userId && !dialogOuvert"
                ref="paiements"
                liste
                module="courrier"
                :user-id="session.userId"
                :impression-en-cours="false"
                @imprimer="imprimerPaye"
            />

            <div class="overflow-hidden rounded-[20px] border carte-douce bg-card" style="border-color: oklch(0.9 0 0)">
                <div class="border-b px-5 py-4" style="border-color: oklch(0.93 0 0)">
                    <label class="flex h-[42px] max-w-[440px] items-center gap-2.5 rounded-full border bg-card px-3.5" style="border-color: oklch(0.9 0 0)">
                        <Icone nom="search" :taille="19" class="text-muted-foreground" />
                        <input v-model="recherche" class="min-w-0 flex-1 border-none bg-transparent text-sm outline-none" placeholder="N° courrier, destinataire, expéditeur, téléphone…">
                    </label>
                </div>
                <div class="overflow-x-auto">
                    <div class="min-w-[880px]">
                        <div class="grid gap-4 px-5 py-3 text-xs uppercase tracking-[0.06em] text-muted-foreground" style="grid-template-columns: 100px 1.4fr 1fr 1fr 110px 110px 90px">
                            <span>N° courrier</span><span>Destinataire</span><span>Destination</span><span>Expéditeur</span><span class="text-right">Frais</span><span>Paiement</span><span>Statut</span>
                        </div>
                        <div
                            v-for="c in courriersAffiches"
                            :key="c.uuid"
                            class="grid cursor-pointer items-center gap-4 border-t px-5 py-3.5 text-sm hover:bg-muted/50"
                            style="grid-template-columns: 100px 1.4fr 1fr 1fr 110px 110px 90px; border-color: oklch(0.93 0 0)"
                            title="Voir les détails"
                            @click="ouvrirDetails(c)"
                        >
                            <span class="font-mono text-[13px]">{{ c.numero_courrier }}</span>
                            <span class="flex min-w-0 flex-col gap-0.5">
                                <span class="truncate font-medium">{{ c.destinataire }}</span>
                                <span class="truncate text-[12.5px] text-muted-foreground">{{ [c.heure.slice(0, 5), c.destinataire_telephone].filter(Boolean).join(' · ') }}</span>
                            </span>
                            <span class="truncate">{{ c.destination }}</span>
                            <span class="truncate">{{ c.expediteur || '—' }}</span>
                            <span class="text-right font-mono text-[13px]">{{ nombreFr(c.montant_total) }} F</span>
                            <span class="truncate text-[13px]">{{ libelleModePaiement(c.mode_paiement) }}</span>
                            <span><span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px]"><span class="size-1.5 rounded-full" style="background: var(--etat-ok)" />Payé</span></span>
                        </div>
                        <div v-if="courriersAffiches.length === 0" class="px-5 py-12 text-center text-sm text-muted-foreground">{{ recherche ? 'Aucun résultat pour cette recherche.' : 'Aucun courrier pour cette date.' }}</div>
                    </div>
                </div>
            </div>
        </div>

        <Dialog v-model:open="dialogOuvert">
            <!-- Hauteur fixe + overflow-hidden : header et footer restent visibles,
                 seul le corps du formulaire défile. -->
            <DialogContent class="flex h-[90vh] w-[92vw] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
                <DialogHeader class="shrink-0 border-b bg-background px-6 py-4">
                    <DialogTitle class="flex items-center gap-2"><Send class="size-5" /> Envoyer un courrier</DialogTitle>
                </DialogHeader>
                <CourrierForm ref="courrierForm" :a-imprimer="aImprimer" @imprime="aImprimer = null" @enregistre="onEnregistre" @fermer="dialogOuvert = false" />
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
                                {{ destination.nombre_courriers }} courrier(s) · {{ destination.nombre_colis }} colis
                                · valeur {{ formatMontant(destination.valeur_colis) }}
                            </p>
                        </div>
                        <span class="font-semibold">{{ formatMontant(destination.montant_total) }}</span>
                    </div>
                    <p v-if="rapportFinDeCaisse.destinations.length === 0" class="text-sm text-muted-foreground">
                        {{ voyageFinDeCaisseId ? 'Aucun courrier pour ce voyage à cette date.' : 'Aucun courrier pour cette date.' }}
                    </p>
                    <div class="space-y-1 border-t pt-2">
                        <div class="flex items-start justify-between gap-4 text-muted-foreground">
                            <span class="shrink-0">Agent(s)</span>
                            <span class="text-right font-medium text-foreground">{{ rapportFinDeCaisse.agents.join(', ') || '—' }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Nombre de colis</span><span>{{ rapportFinDeCaisse.nombre_colis }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Valeur des colis (déclarée)</span><span>{{ formatMontant(rapportFinDeCaisse.valeur_colis) }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Dont espèces</span><span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.montant_total - (rapportFinDeCaisse.mobile_money_total ?? 0)) }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Dont mobile money</span><span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.mobile_money_total ?? 0) }}</span>
                        </div>
                        <div class="flex items-center justify-between font-semibold">
                            <span>{{ rapportFinDeCaisse.nombre_courriers }} courrier(s) au total</span>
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

        <!-- Détails d'un courrier : réimpression de l'étiquette. -->
        <Dialog v-model:open="detailsOuvert">
            <DialogContent class="max-h-[92vh] w-[92vw] max-w-2xl overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle class="flex items-center gap-2"><Send class="size-5" /> Courrier {{ courrierDetails?.numero_courrier }}</DialogTitle>
                </DialogHeader>
                <div v-if="courrierDetails" class="space-y-4">
                    <div class="rounded-[20px] border carte-douce p-4">
                        <p class="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Destination</p>
                        <p class="text-base font-semibold">{{ courrierDetails.destination }}<span v-if="courrierDetails.agence_arrivee" class="font-normal text-muted-foreground"> — {{ courrierDetails.agence_arrivee }}</span></p>
                        <p class="text-sm text-muted-foreground">{{ courrierDetails.voyage ? `Voyage du ${courrierDetails.voyage}` : 'Aucun voyage précis' }}</p>
                    </div>

                    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <div class="rounded-[20px] border carte-douce p-4">
                            <p class="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Expéditeur</p>
                            <p class="text-base font-semibold">{{ courrierDetails.expediteur_nom }}</p>
                            <p class="text-sm text-muted-foreground">{{ courrierDetails.expediteur_telephone }}</p>
                        </div>
                        <div class="rounded-[20px] border carte-douce p-4">
                            <p class="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Destinataire</p>
                            <p class="text-base font-semibold">{{ courrierDetails.destinataire_nom }}</p>
                            <p class="text-sm text-muted-foreground">{{ courrierDetails.destinataire_telephone }}</p>
                        </div>
                    </div>

                    <div class="rounded-[20px] border carte-douce p-4">
                        <p class="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Colis</p>
                        <div class="space-y-2">
                            <div v-for="(ligne, i) in courrierDetails.colis" :key="i" class="flex items-center justify-between gap-3">
                                <span class="font-medium">{{ ligne.quantite }} × {{ ligne.nom }} <span class="font-normal text-muted-foreground">({{ typeColisLabel[ligne.type] ?? ligne.type }})</span></span>
                                <span class="shrink-0 font-medium">{{ formatMontant(ligne.montant) }}</span>
                            </div>
                        </div>
                        <div class="mt-3 flex items-center justify-between border-t pt-2 text-sm">
                            <span class="text-muted-foreground">Valeur des colis (déclarée)</span>
                            <span class="font-semibold">{{ formatMontant(courrierDetails.montant_colis) }}</span>
                        </div>
                    </div>

                    <div class="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border carte-douce bg-muted/30 px-4 py-3">
                        <div class="text-sm text-muted-foreground">
                            Enregistré le {{ formatDateHeure(courrierDetails.created_at) }}<span v-if="courrierDetails.agent"> par {{ courrierDetails.agent }}</span>
                        </div>
                        <div class="text-right">
                            <p class="text-sm text-muted-foreground">Frais d'expédition (encaissé)</p>
                            <p class="text-2xl font-bold">{{ formatMontant(courrierDetails.montant_total) }}</p>
                        </div>
                    </div>
                </div>
                <p v-if="erreurReimpression" class="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {{ erreurReimpression }}
                </p>
                <DialogFooter class="gap-2">
                    <Button variant="outline" @click="detailsOuvert = false">Fermer</Button>
                    <Button @click="reimprimer('etiquette')"><Printer /> Réimprimer étiquette (talon)</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>

        <GestionLotsDialog
            v-model:open="lotsOuvert"
            type="courrier"
            :date="dateFiltre"
            :agence-id="session.agenceId"
            :user-id="session.userId"
        />

        <div class="zone-impression hidden print:block">
            <FinDeCaisseSimpleRecu
                v-if="finDeCaisseOuvert && rapportFinDeCaisse"
                titre="FIN DE CAISSE — COURRIER"
                :agence="config.agence ? `${config.agence.nom} — ${config.agence.ville_nom}` : ''"
                :caissier="session.nom"
                :date="rapportFinDeCaisse.date"
                libelle-compteur="Nombre de courriers"
                :nombre="rapportFinDeCaisse.nombre_courriers"
                :montant-total="rapportFinDeCaisse.montant_total"
                :voyage="voyageFinDeCaisseLibelle"
                :agents="rapportFinDeCaisse.agents"
                :lignes="lignesRapportFinDeCaisse"
                :details="detailsRapportFinDeCaisse"
            />
            <CourrierRecu v-if="detailsOuvert && recuReimpression" :recu="recuReimpression" :partie="partieReimpression === 'tout' ? 'recu' : partieReimpression" />
        </div>
    </AppSidebarLayout>
</template>

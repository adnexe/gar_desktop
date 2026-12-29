<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { Boxes, BriefcaseBusiness, ClipboardList, Globe2, Package, Plus, Printer, Send } from '@lucide/vue';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import CarteKpi from '@/Components/CarteKpi.vue';
import Icone from '@/Components/Icone.vue';
import PageEntete from '@/Components/PageEntete.vue';
import { useLiensProfonds } from '@/composables/useLiensProfonds';
import CourrierInternationalForm from '@/Components/courrier-international/CourrierInternationalForm.vue';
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
import { choisirSalutation } from '@/composables/useSalutation';
import { useCompteurAnime } from '@/composables/useCompteurAnime';
import { useDateCaisseFiltre } from '@/composables/useDateCaisseFiltre';
import { hauteurZoneImpressionMm } from '@/lib/impression';
import { construireLienSuiviDepuisPoste } from '@/lib/suiviPublic';
import { useConfigStore } from '@/Stores/config';
import { useSessionStore } from '@/Stores/session';
import PaiementMobile from '@/Components/vente/PaiementMobile.vue';
import { libelleModePaiement } from '@/types/paiement';
import type { CourrierInternationalDuJour } from '@/types/courrier-international';
import { creerProtectionChargement, insererEnTeteSansDoublon } from '@/lib/listeTransactions';
import { nombreFr, sommeMontants } from '@/lib/montant';

type RapportDestination = { destination: string; nombre_courriers: number; nombre_colis: number; montant_total: number; valeur_colis: number };
type RapportFinDeCaisse = {
    date: string;
    destinations: RapportDestination[];
    nombre_courriers: number;
    nombre_colis: number;
    montant_total: number;
    valeur_colis: number;
    mobile_money_total?: number;
    agents: string[];
};
interface DetailsCourrierInternational {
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
    colis: { nom: string; type: string; quantite: number; montant: number; poids_kg?: number | null }[];
}

const config = useConfigStore();
const session = useSessionStore();
const userIdFiltre = computed(() => ['super_admin', 'admin', 'chef_gare'].includes(session.role) ? null : session.userId);

const { dateFiltre, aujourdhui, actualiserJourDeCaisse } = useDateCaisseFiltre();
const courriers = ref<CourrierInternationalDuJour[]>([]);
const protectionChargementCourriers = creerProtectionChargement();
const recherche = ref('');
const dialogOuvert = ref(false);
const lotsOuvert = ref(false);
const form = ref<InstanceType<typeof CourrierInternationalForm> | null>(null);

const courriersAffiches = computed(() => {
    const t = recherche.value.trim().toLowerCase();
    if (!t) return courriers.value;
    return courriers.value.filter((c) =>
        (c.numero_courrier ?? '').toLowerCase().includes(t) ||
        (c.destination ?? '').toLowerCase().includes(t) ||
        (c.destinataire ?? '').toLowerCase().includes(t) ||
        (c.destinataire_telephone ?? '').toLowerCase().includes(t) ||
        (c.expediteur ?? '').toLowerCase().includes(t) ||
        (c.expediteur_telephone ?? '').toLowerCase().includes(t),
    );
});
const totalDuJour = computed(() => sommeMontants(courriers.value, (c) => c.montant_total));
const valeurDuJour = computed(() => sommeMontants(courriers.value, (c) => c.valeur_colis));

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
    const donnees = (await window.api.courrierInternational.duJour(session.agenceId, dateFiltre.value, userIdFiltre.value)) as CourrierInternationalDuJour[];
    if (protectionChargementCourriers.estCourant(revision)) courriers.value = donnees;
}

function ouvrir() {
    form.value?.resetTout();
    dialogOuvert.value = true;
}

function onEnregistre(courrier: CourrierInternationalDuJour) {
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
const rapportFinDeCaisse = ref<RapportFinDeCaisse | null>(null);
const erreurImpression = ref('');
const impressionEnCours = ref(false);
const salutationFinDeCaisse = ref('');
const { valeur: totalAnime, animerVers: animerTotal } = useCompteurAnime();
const lignesRapportFinDeCaisse = computed(() => rapportFinDeCaisse.value?.destinations.map((destination) => ({
    id: null,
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
        { libelle: 'Valeur déclarée', valeur: formatMontant(r.valeur_colis) },
    ];
});

async function ouvrirFinDeCaisse() {
    if (!session.agenceId) return;
    salutationFinDeCaisse.value = choisirSalutation();
    rapportFinDeCaisse.value = null;
    finDeCaisseOuvert.value = true;
    rapportFinDeCaisse.value = (await window.api.courrierInternational.finDeCaisse(
        session.agenceId,
        dateFiltre.value,
        userIdFiltre.value,
    )) as RapportFinDeCaisse;
    animerTotal(rapportFinDeCaisse.value.montant_total);
}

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

const detailsOuvert = ref(false);
const courrierDetails = ref<DetailsCourrierInternational | null>(null);
const erreurReimpression = ref('');
const partieReimpression = ref<'tout' | 'recu' | 'etiquette'>('tout');
const suiviUrlReimpression = ref<string | null>(null);
const typeLabel: Record<string, string> = {
    document: 'Document',
    colis: 'Colis',
    carton: 'Carton',
    objet_valeur: 'Objet de valeur',
    autre: 'Autre',
};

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
        colis: c.colis.map((ligne) => ({ ...ligne, type: typeLabel[ligne.type] ?? ligne.type })),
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

async function ouvrirDetails(c: CourrierInternationalDuJour) {
    erreurReimpression.value = '';
    courrierDetails.value = (await window.api.courrierInternational.details(c.uuid)) as DetailsCourrierInternational | null;
    suiviUrlReimpression.value = courrierDetails.value
        ? await construireLienSuiviDepuisPoste('courrier-international', courrierDetails.value.numero_courrier, courrierDetails.value.uuid)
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
    <AppSidebarLayout titre="Courrier international">
        <div class="flex flex-col gap-6">
            <PageEntete titre="Courrier international" description="Suivre les envois hors Côte d'Ivoire et imprimer les reçus">
                <Input v-model="dateFiltre" type="date" class="w-44 text-sm" />
                <RecupererVentesButton section="courrier_international" :date="dateFiltre" @recupere="charger" />
                <ExporterVentesButton module="courriers_internationaux" :date="dateFiltre" :user-id="userIdFiltre" />
                <Button variant="outline" @click="lotsOuvert = true"><Icone nom="description" :taille="19" />Bordereaux</Button>
                <Button variant="outline" @click="ouvrirFinDeCaisse"><Icone nom="point_of_sale" :taille="19" />Fin de caisse</Button>
                <Button class="px-[18px] font-semibold" @click="ouvrir"><Icone nom="add" :taille="20" />Nouvel envoi</Button>
            </PageEntete>

            <section class="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                <CarteKpi compacte libelle="Envois" :note="dateFiltre === aujourdhui() ? &quot;aujourd'hui&quot; : dateFiltre" :valeur="String(courriers.length).padStart(2, '0')" />
                <CarteKpi compacte libelle="Frais encaissés" note="frais d'expédition" :valeur="nombreFr(totalDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Valeur déclarée" note="base remboursement / perte" :valeur="nombreFr(valeurDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Espèces" note="payé à la caisse" :valeur="nombreFr(totalDuJour - mobileMoneyDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Mobile money" note="payé en ligne" :valeur="nombreFr(mobileMoneyDuJour)" unite="FCFA" />
            </section>

            <PaiementMobile
                v-if="session.userId && !dialogOuvert"
                ref="paiements"
                liste
                module="courrier_international"
                :user-id="session.userId"
                :impression-en-cours="false"
                @imprimer="imprimerPaye"
            />

            <div class="overflow-hidden rounded-[20px] border carte-douce bg-card" style="border-color: oklch(0.9 0 0)">
                <div class="border-b px-5 py-4" style="border-color: oklch(0.93 0 0)">
                    <label class="flex h-[42px] max-w-[440px] items-center gap-2.5 rounded-full border bg-card px-3.5" style="border-color: oklch(0.9 0 0)">
                        <Icone nom="search" :taille="19" class="text-muted-foreground" />
                        <input v-model="recherche" class="min-w-0 flex-1 border-none bg-transparent text-sm outline-none" placeholder="N° courrier, destination, client, téléphone…">
                    </label>
                </div>
                <div class="overflow-x-auto">
                    <div class="min-w-[880px]">
                        <div class="grid gap-4 px-5 py-3 text-xs uppercase tracking-[0.06em] text-muted-foreground" style="grid-template-columns: 100px 1.4fr 1fr 1fr 110px 110px 90px">
                            <span>N° courrier</span><span>Destinataire</span><span>Destination</span><span>Valeur</span><span class="text-right">Frais</span><span>Paiement</span><span>Statut</span>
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
                            <span class="truncate font-mono text-[13px]">{{ nombreFr(c.valeur_colis) }} F</span>
                            <span class="text-right font-mono text-[13px]">{{ nombreFr(c.montant_total) }} F</span>
                            <span class="truncate text-[13px]">{{ libelleModePaiement(c.mode_paiement) }}</span>
                            <span><span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px]"><span class="size-1.5 rounded-full" style="background: var(--etat-ok)" />Payé</span></span>
                        </div>
                        <div v-if="courriersAffiches.length === 0" class="px-5 py-12 text-center text-sm text-muted-foreground">{{ recherche ? 'Aucun résultat pour cette recherche.' : 'Aucun courrier international pour cette date.' }}</div>
                    </div>
                </div>
            </div>
        </div>

        <Dialog v-model:open="dialogOuvert">
            <DialogContent class="flex h-[90vh] w-[92vw] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
                <DialogHeader class="shrink-0 border-b bg-background px-6 py-4">
                    <DialogTitle class="flex items-center gap-2"><Globe2 class="size-5" /> Nouvel envoi international</DialogTitle>
                </DialogHeader>
                <CourrierInternationalForm ref="form" :a-imprimer="aImprimer" @imprime="aImprimer = null" @enregistre="onEnregistre" @fermer="dialogOuvert = false" />
            </DialogContent>
        </Dialog>

        <GestionLotsDialog
            v-model:open="lotsOuvert"
            type="courrier_international"
            :date="dateFiltre"
            :agence-id="session.agenceId"
            :user-id="session.userId"
        />

        <Dialog v-model:open="finDeCaisseOuvert">
            <DialogContent class="max-w-3xl">
                <DialogHeader>
                    <DialogTitle>Fin de caisse courrier international</DialogTitle>
                </DialogHeader>
                <div v-if="rapportFinDeCaisse" class="space-y-4">
                    <div class="rounded-[20px] border carte-douce bg-muted/30 p-4">
                        <p class="text-sm text-muted-foreground">{{ salutationFinDeCaisse }}, {{ session.nom }}</p>
                        <p class="text-3xl font-bold">{{ formatMontant(totalAnime) }}</p>
                        <p class="text-sm text-muted-foreground">
                            {{ rapportFinDeCaisse.nombre_courriers }} courrier(s) · {{ rapportFinDeCaisse.nombre_colis }} colis
                        </p>
                        <p class="text-sm text-muted-foreground">
                            Dont espèces : <span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.montant_total - (rapportFinDeCaisse.mobile_money_total ?? 0)) }}</span>
                            · Dont mobile money : <span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.mobile_money_total ?? 0) }}</span>
                        </p>
                    </div>
                    <div class="hidden print:block">
                        <FinDeCaisseSimpleRecu
                            titre="Fin de caisse - courrier international"
                            :agence="config.agence?.nom ?? 'Agence'"
                            :caissier="session.nom"
                            :date="dateFiltre"
                            libelle-compteur="Courriers"
                            :nombre="rapportFinDeCaisse.nombre_courriers"
                            :montant-total="rapportFinDeCaisse.montant_total"
                            :agents="rapportFinDeCaisse.agents"
                            :lignes="lignesRapportFinDeCaisse"
                            :details="detailsRapportFinDeCaisse"
                        />
                    </div>
                    <div class="rounded-[20px] border carte-douce">
                        <div v-for="ligne in lignesRapportFinDeCaisse" :key="ligne.libelle" class="flex items-center justify-between gap-3 border-b px-4 py-3 last:border-0">
                            <div>
                                <p class="font-medium">{{ ligne.libelle }}</p>
                                <p class="text-xs text-muted-foreground">{{ ligne.nombre }} courrier(s) · {{ ligne.complement }}</p>
                            </div>
                            <p class="font-semibold">{{ formatMontant(ligne.montant_total) }}</p>
                        </div>
                    </div>
                    <p v-if="erreurImpression" class="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{{ erreurImpression }}</p>
                </div>
                <div v-else class="py-8 text-center text-sm text-muted-foreground">
                    Chargement du rapport...
                </div>
                <DialogFooter>
                    <Button variant="outline" @click="finDeCaisseOuvert = false">Fermer</Button>
                    <Button :disabled="!rapportFinDeCaisse || impressionEnCours" @click="imprimerFinDeCaisse">
                        <Spinner v-if="impressionEnCours" />
                        <Printer v-else />
                        Imprimer
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>

        <Dialog v-model:open="detailsOuvert">
            <DialogContent class="max-h-[92vh] w-[92vw] max-w-2xl overflow-y-auto sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle class="flex items-center gap-2"><Globe2 class="size-5" /> Courrier international {{ courrierDetails?.numero_courrier }}</DialogTitle>
                </DialogHeader>
                <div v-if="courrierDetails && recuReimpression" class="space-y-4">
                    <div class="rounded-[20px] border carte-douce p-4">
                        <p class="mb-2 text-xs font-semibold tracking-wide text-muted-foreground uppercase">Destination</p>
                        <p class="text-base font-semibold">{{ courrierDetails.destination }}</p>
                        <p class="text-sm text-muted-foreground">N° {{ courrierDetails.numero_courrier }}</p>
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
                            <div v-for="(colis, i) in courrierDetails.colis" :key="i" class="flex items-center justify-between gap-3">
                                <span class="font-medium">
                                    {{ colis.quantite }} × {{ colis.nom }}
                                    <span class="font-normal text-muted-foreground">({{ typeLabel[colis.type] ?? colis.type }})</span>
                                </span>
                                <span class="shrink-0 font-medium">{{ formatMontant(colis.montant) }}</span>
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

                    <div class="zone-impression hidden print:block">
                        <CourrierRecu :recu="recuReimpression" :partie="partieReimpression" />
                    </div>
                </div>
                <p v-if="erreurReimpression" class="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{{ erreurReimpression }}</p>
                <DialogFooter class="gap-2">
                    <Button variant="outline" @click="detailsOuvert = false">Fermer</Button>
                    <Button @click="reimprimer('etiquette')">
                        <Printer />
                        Réimprimer étiquette (talon)
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    </AppSidebarLayout>
</template>

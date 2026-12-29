<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { BriefcaseBusiness, ClipboardList, Plus, Printer, Receipt, Stamp, Ticket } from '@lucide/vue';
import AppSidebarLayout from '@/Layouts/app/AppSidebarLayout.vue';
import CarteKpi from '@/Components/CarteKpi.vue';
import Icone from '@/Components/Icone.vue';
import PageEntete from '@/Components/PageEntete.vue';
import { nombreFr } from '@/lib/montant';
import { useLiensProfonds } from '@/composables/useLiensProfonds';
import ExporterVentesButton from '@/Components/ExporterVentesButton.vue';
import RecupererVentesButton from '@/Components/RecupererVentesButton.vue';
import PaiementMobile from '@/Components/vente/PaiementMobile.vue';
import VenteForm from '@/Components/vente/VenteForm.vue';
import FinDeCaisseRecu, { type RapportFinDeCaisse } from '@/Components/vente/FinDeCaisseRecu.vue';
import { Badge } from '@/Components/ui/badge';
import { Button } from '@/Components/ui/button';
import { Input } from '@/Components/ui/input';
import { Spinner } from '@/Components/ui/spinner';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogFooter,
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
import { useConfigStore } from '@/Stores/config';
import { useSessionStore } from '@/Stores/session';
import type { VenteDuJour } from '@/types/vente';
import { useDateCaisseFiltre } from '@/composables/useDateCaisseFiltre';
import { creerProtectionChargement, insererEnTeteSansDoublon } from '@/lib/listeTransactions';

interface Ville { id: number; uuid: string; nom: string }

const config = useConfigStore();
const session = useSessionStore();

const villes = ref<Ville[]>([]);
const dialogOuvert = ref(false);
const venteForm = ref<InstanceType<typeof VenteForm> | null>(null);
const paiements = ref<InstanceType<typeof PaiementMobile> | null>(null);
const billetAImprimer = ref<string | null>(null);

function ouvrirVente() {
    venteForm.value?.resetTout();
    dialogOuvert.value = true;
}

const { dateFiltre, aujourdhui, actualiserJourDeCaisse } = useDateCaisseFiltre();

const ventesDuJour = ref<VenteDuJour[]>([]);
const protectionChargementVentes = creerProtectionChargement();
const recherche = ref('');
const userIdFinDeCaisse = computed(() => ['super_admin', 'admin', 'chef_gare'].includes(session.role) ? null : session.userId);
// Filtre local : numéro de ticket, nom/prénoms ou téléphone du client.
const ventesAffichees = computed(() => {
    const t = recherche.value.trim().toLowerCase();
    if (!t) return ventesDuJour.value;
    return ventesDuJour.value.filter((v) =>
        (v.numero_ticket ?? '').toLowerCase().includes(t) ||
        (v.client ?? '').toLowerCase().includes(t) ||
        (v.client_telephone ?? '').toLowerCase().includes(t),
    );
});
const totalDuJour = computed(() => ventesDuJour.value.reduce((total, vente) => total + vente.total, 0));
const timbreDuJour = computed(() => ventesDuJour.value.reduce((total, vente) => total + vente.timbre, 0));
const mobileMoneyDuJour = computed(() => ventesDuJour.value.reduce((total, vente) => total + (vente.mode_paiement === 'mobile_money' ? vente.total : 0), 0));
const sourceTickets = ref('serveur');
const recuperationLocaleDisponible = ref(false);
async function lireRecuperationLocale(voyageId?: number | null) {
    if (session.role !== 'super_admin' || !session.userId) return null;
    return window.api.config.ticketsRecuperes({ date: dateFiltre.value, userId: session.userId, voyageId });
}
async function apresRecuperation() {
    const local = await lireRecuperationLocale();
    sourceTickets.value = local?.modeClient && local.disponible ? 'local' : 'serveur';
    await chargerVentes();
}

async function chargerVentes() {
    const revision = protectionChargementVentes.commencer();
    if (!session.agenceId) {
        if (protectionChargementVentes.estCourant(revision)) ventesDuJour.value = [];
        return;
    }

    const local = await lireRecuperationLocale();
    if (!protectionChargementVentes.estCourant(revision)) return;
    recuperationLocaleDisponible.value = Boolean(local?.modeClient && local.disponible);
    if (sourceTickets.value === 'local' && recuperationLocaleDisponible.value) {
        ventesDuJour.value = local!.ventes as VenteDuJour[];
        return;
    }
    const ventes = (await window.api.vente.ventesDuJour(session.agenceId, dateFiltre.value, userIdFinDeCaisse.value)) as VenteDuJour[];
    if (protectionChargementVentes.estCourant(revision)) ventesDuJour.value = ventes;
}

function onVendu(vente: VenteDuJour) {
    sourceTickets.value = 'serveur';
    actualiserJourDeCaisse();
    if (dateFiltre.value === aujourdhui()) {
        protectionChargementVentes.invalider();
        ventesDuJour.value = insererEnTeteSansDoublon(ventesDuJour.value, vente);
    }
}

watch(dateFiltre, chargerVentes);
watch(sourceTickets, chargerVentes);

// La fenêtre de vente fermée, la liste d'attente reprend ce qui s'y est lancé.
watch(dialogOuvert, (ouvert) => {
    if (!ouvert) paiements.value?.recharger();
});

/** Paiement vérifié : la fenêtre de vente, qui sait imprimer, sort le billet. */
function imprimerPaye(uuid: string) {
    billetAImprimer.value = uuid;
    dialogOuvert.value = true;
}

useLiensProfonds({
    charger: async () => {
        villes.value = await window.api.referentiel.villes();
        await chargerVentes();
    },
    finDeCaisse: () => ouvrirFinDeCaisse(),
});

const finDeCaisseOuvert = ref(false);
const rapportFinDeCaisse = ref<RapportFinDeCaisse | null>(null);
const erreurImpression = ref('');
const impressionEnCours = ref(false);
const salutationFinDeCaisse = ref('');
const { valeur: totalAnime, animerVers: animerTotal } = useCompteurAnime();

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
    if (sourceTickets.value === 'local' && recuperationLocaleDisponible.value) {
        const local = await lireRecuperationLocale(voyageFinDeCaisseId.value || null);
        rapportFinDeCaisse.value = local?.rapport as RapportFinDeCaisse;
        if (rapportFinDeCaisse.value) animerTotal(rapportFinDeCaisse.value.montant_total);
        return;
    }
    rapportFinDeCaisse.value = (await window.api.vente.finDeCaisse(
        session.agenceId,
        dateFiltre.value,
        userIdFinDeCaisse.value,
        voyageFinDeCaisseId.value || null,
    )) as RapportFinDeCaisse;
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
    voyagesFinDeCaisse.value = sourceTickets.value === 'local' && recuperationLocaleDisponible.value
        ? ((await lireRecuperationLocale())?.voyages ?? []) as VoyageFinDeCaisse[]
        : (await window.api.vente.voyagesFinDeCaisse(session.agenceId, dateFiltre.value)) as VoyageFinDeCaisse[];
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

const formatMontant = (montant: number) => new Intl.NumberFormat('fr-FR').format(montant) + ' FCFA';
</script>

<template>
    <AppSidebarLayout titre="Vente de tickets">
        <div class="flex flex-col gap-6">
            <PageEntete titre="Vente de tickets" description="Vendre et imprimer des billets, suivre les ventes du jour">
                <Input v-model="dateFiltre" type="date" class="w-44 text-sm" />
                <RecupererVentesButton section="ticket" :date="dateFiltre" @recupere="apresRecuperation" />
                <ExporterVentesButton module="tickets" :date="dateFiltre" :user-id="userIdFinDeCaisse" />
                <Button variant="outline" @click="ouvrirFinDeCaisse"><Icone nom="point_of_sale" :taille="19" />Fin de caisse</Button>
                <Button class="px-[18px] font-semibold" :disabled="!session.agenceId" @click="ouvrirVente"><Icone nom="add" :taille="20" />Vendre un ticket</Button>
            </PageEntete>

            <div v-if="recuperationLocaleDisponible" class="flex flex-wrap items-center gap-3">
                <Select v-model="sourceTickets">
                    <SelectTrigger class="w-full sm:w-72" aria-label="Ventes affichées"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="serveur">Ventes de la caisse serveur</SelectItem>
                        <SelectItem value="local">Ventes récupérées sur ce poste</SelectItem>
                    </SelectContent>
                </Select>
                <span v-if="sourceTickets === 'local'" class="text-sm text-amber-700 dark:text-amber-300">Copie locale : les ventes non encore sauvegardées dans admin peuvent manquer.</span>
            </div>

            <section class="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
                <CarteKpi compacte libelle="Tickets" :note="dateFiltre === aujourdhui() ? &quot;aujourd'hui&quot; : dateFiltre" :valeur="String(ventesDuJour.length).padStart(2, '0')" />
                <CarteKpi compacte libelle="Montant total" note="prix + timbre" :valeur="nombreFr(totalDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Timbre total" note="timbre fiscal" :valeur="nombreFr(timbreDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Espèces" note="payé à la caisse" :valeur="nombreFr(totalDuJour - mobileMoneyDuJour)" unite="FCFA" />
                <CarteKpi compacte libelle="Mobile money" note="payé en ligne" :valeur="nombreFr(mobileMoneyDuJour)" unite="FCFA" />
            </section>

            <PaiementMobile
                v-if="session.userId && !dialogOuvert"
                ref="paiements"
                liste
                :user-id="session.userId"
                :impression-en-cours="false"
                @imprimer="imprimerPaye"
            />

            <div class="overflow-hidden rounded-[20px] border carte-douce bg-card" style="border-color: oklch(0.9 0 0)">
                <div class="border-b px-5 py-4" style="border-color: oklch(0.93 0 0)">
                    <label class="flex h-[42px] max-w-[440px] items-center gap-2.5 rounded-full border bg-card px-3.5" style="border-color: oklch(0.9 0 0)">
                        <Icone nom="search" :taille="19" class="text-muted-foreground" />
                        <input v-model="recherche" class="min-w-0 flex-1 border-none bg-transparent text-sm outline-none" placeholder="N° ticket, client, téléphone…">
                    </label>
                </div>
                <div class="overflow-x-auto">
                    <div class="min-w-[1060px]">
                        <div class="grid gap-2.5 px-5 py-3 text-xs uppercase tracking-[0.06em] text-muted-foreground" style="grid-template-columns: 56px 104px minmax(150px,1.3fr) 52px minmax(110px,1fr) 80px 66px 96px 92px 104px">
                            <span>Heure</span><span>N° ticket</span><span>Trajet</span><span>Place</span><span>Client</span><span class="text-right">Prix</span><span class="text-right">Timbre</span><span class="text-right">Commission</span><span class="text-right">Total</span><span>Paiement</span>
                        </div>
                        <div
                            v-for="vente in ventesAffichees"
                            :key="vente.uuid"
                            class="grid items-center gap-2.5 border-t px-5 py-3.5 text-sm hover:bg-muted/50"
                            style="grid-template-columns: 56px 104px minmax(150px,1.3fr) 52px minmax(110px,1fr) 80px 66px 96px 92px 104px; border-color: oklch(0.93 0 0)"
                        >
                            <span class="font-mono text-[13px]">{{ vente.heure.slice(0, 5) }}</span>
                            <span class="font-mono text-[13px]">{{ vente.numero_ticket }}</span>
                            <span class="truncate">{{ vente.trajet }}</span>
                            <span class="font-mono text-[13px]">N° {{ vente.numero_place }}</span>
                            <span class="truncate font-medium">{{ vente.client ?? '—' }}</span>
                            <span class="text-right font-mono text-[13px]">{{ nombreFr(vente.montant) }} F</span>
                            <span class="text-right font-mono text-[13px]">{{ nombreFr(vente.timbre) }} F</span>
                            <span class="text-right font-mono text-[13px]">{{ vente.commission > 0 ? nombreFr(vente.commission) + ' F' : '—' }}</span>
                            <span class="text-right font-mono text-[13px] font-semibold">{{ nombreFr(vente.total) }} F</span>
                            <span class="truncate text-[13px]">{{ vente.mode_paiement === 'mobile_money' ? 'Mobile money' : 'Espèces' }}</span>
                        </div>
                        <div v-if="ventesAffichees.length === 0" class="px-5 py-12 text-center text-sm text-muted-foreground">{{ recherche ? 'Aucun résultat pour cette recherche.' : 'Aucune vente enregistrée pour cette date.' }}</div>
                    </div>
                </div>
            </div>
        </div>

        <Dialog v-model:open="dialogOuvert">
            <!-- Hauteur fixe + overflow-hidden : pas de scroll global, chaque
                 colonne du formulaire gère son propre défilement interne. -->
            <DialogContent class="flex h-[90vh] w-[96vw] max-w-[96vw] flex-col gap-0 overflow-hidden p-0 sm:max-w-[96vw] xl:max-w-7xl">
                <DialogHeader class="shrink-0 border-b bg-background px-6 py-4">
                    <DialogTitle class="flex items-center gap-2">
                        <Ticket class="size-5" /> Vente de tickets
                        <Badge v-if="config.agence" variant="outline" class="ml-auto mr-6">
                            {{ config.agence.nom }} — {{ config.agence.ville_nom }}
                        </Badge>
                    </DialogTitle>
                </DialogHeader>

                <VenteForm
                    :a-imprimer="billetAImprimer"
                    @imprime="billetAImprimer = null"
                    ref="venteForm"
                    :agence-id="config.agence?.id ?? null"
                    :ville-depart-id="config.agence?.ville_id ?? null"
                    :villes="villes"
                    @vendu="onVendu"
                    @fermer="dialogOuvert = false"
                />
            </DialogContent>
        </Dialog>

        <!-- Rapport de fin de caisse : nombre de tickets et montant par trajet,
             pour faire le point avec le chef de gare avant de clôturer. -->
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

                <p v-if="voyageFinDeCaisseChoisi" class="rounded-md bg-muted/40 px-3 py-2 text-sm">
                    Places vendues : <span class="font-semibold">{{ voyageFinDeCaisseChoisi.places_vendues }}</span>
                    · Places restantes : <span class="font-semibold">{{ voyageFinDeCaisseChoisi.places_total - voyageFinDeCaisseChoisi.places_vendues }}</span>
                </p>

                <div v-if="rapportFinDeCaisse" class="space-y-2 text-sm">
                    <div v-for="v in rapportFinDeCaisse.voyages" :key="v.trajet_id" class="rounded-md border px-3 py-2">
                        <div class="flex items-center justify-between">
                            <div>
                                <p class="font-medium">{{ v.trajet }}</p>
                                <p class="text-xs text-muted-foreground">{{ v.heure_depart }} · {{ v.nombre_tickets }} ticket(s)</p>
                            </div>
                            <span class="font-semibold">{{ formatMontant(v.montant_total) }}</span>
                        </div>
                        <p v-if="v.commission_total > 0" class="mt-1 flex justify-between text-xs text-muted-foreground">
                            <span>dont commission courtier</span>
                            <span>-{{ formatMontant(v.commission_total) }}</span>
                        </p>
                    </div>
                    <p v-if="rapportFinDeCaisse.voyages.length === 0" class="text-sm text-muted-foreground">
                        Aucune vente pour cette date.
                    </p>
                    <div class="space-y-1 border-t pt-2">
                        <div class="flex items-start justify-between gap-4 text-muted-foreground">
                            <span class="shrink-0">Agent(s)</span>
                            <span class="text-right font-medium text-foreground">{{ rapportFinDeCaisse.agents.join(', ') || '—' }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Total billets</span>
                            <span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.montant_ventes_total) }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Total timbre</span>
                            <span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.timbre_total) }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Total commission</span>
                            <span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.commission_total) }}</span>
                        </div>
                        <div class="flex items-center justify-between font-semibold">
                            <span>{{ rapportFinDeCaisse.nombre_tickets_total }} ticket(s) au total</span>
                            <span class="text-lg">{{ formatMontant(totalAnime) }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Dont espèces</span>
                            <span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.montant_total - (rapportFinDeCaisse.mobile_money_total ?? 0)) }}</span>
                        </div>
                        <div class="flex items-center justify-between text-muted-foreground">
                            <span>Dont mobile money</span>
                            <span class="font-medium text-foreground">{{ formatMontant(rapportFinDeCaisse.mobile_money_total ?? 0) }}</span>
                        </div>
                        <div class="flex items-center justify-between font-semibold text-emerald-700 dark:text-emerald-400">
                            <span>Net à remettre en espèces</span>
                            <span class="text-lg">{{ formatMontant(rapportFinDeCaisse.montant_net_total - (rapportFinDeCaisse.mobile_money_total ?? 0)) }}</span>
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

        <div class="zone-impression hidden print:block">
            <FinDeCaisseRecu
                v-if="finDeCaisseOuvert"
                :rapport="rapportFinDeCaisse"
                :agence="config.agence ? `${config.agence.nom} — ${config.agence.ville_nom}` : ''"
                :caissier="session.nom"
                :voyage="voyageFinDeCaisseLibelle"
                :places-vendues="voyageFinDeCaisseChoisi?.places_vendues"
                :places-restantes="voyageFinDeCaisseChoisi ? voyageFinDeCaisseChoisi.places_total - voyageFinDeCaisseChoisi.places_vendues : undefined"
            />
        </div>
    </AppSidebarLayout>
</template>

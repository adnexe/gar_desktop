<script setup lang="ts">
import { watchDebounced } from '@vueuse/core';
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue';
import { Check, Printer, Search, X } from '@lucide/vue';
import { Button } from '@/Components/ui/button';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/Components/ui/dialog';
import { Input } from '@/Components/ui/input';
import { Label } from '@/Components/ui/label';
import { Spinner } from '@/Components/ui/spinner';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/Components/ui/select';
import BagageRecu from '@/Components/bagage/BagageRecu.vue';
import ChoixModePaiement from '@/Components/paiement/ChoixModePaiement.vue';
import NumeroPaiement from '@/Components/paiement/NumeroPaiement.vue';
import PaiementMobile from '@/Components/vente/PaiementMobile.vue';
import { useModePaiement } from '@/composables/useModePaiement';
import { dateHeureRecu } from '@/lib/dateRecu';
import { useConfigStore, type CompagnieLocale } from '@/Stores/config';
import { attendreRenduImpression, hauteurZoneImpressionMm } from '@/lib/impression';
import { construireLienSuiviDepuisPoste } from '@/lib/suiviPublic';
import { useSessionStore } from '@/Stores/session';
import type { BagageDuJour } from '@/types/bagage';

interface Ville { id: number; uuid: string; nom: string }
interface VoyageOption { id: number; uuid: string; date_depart: string; heure_depart: string; itineraire_nom: string | null }

interface TicketTrouve {
    id: number;
    uuid: string;
    numero_ticket: string;
    voyage_id: number;
    voyage_uuid: string;
    numero_place: number;
    trajet_nom: string | null;
    client_nom: string | null;
    client_prenoms: string | null;
    client_telephone: string | null;
    ville_depart_nom: string;
    ville_arrivee_id: number;
    ville_arrivee_nom: string;
    date_depart: string;
    heure_depart: string;
}

/** `aImprimer` : un bagage que le client vient de payer en ligne, à sortir à l'ouverture. */
const props = defineProps<{ aImprimer?: string | null }>();
const emit = defineEmits<{
    enregistre: [bagage: BagageDuJour];
    fermer: [];
    imprime: [];
}>();

const config = useConfigStore();
const session = useSessionStore();

const code = ref('');
const ticket = ref<TicketTrouve | null>(null);
const rechercheEffectuee = ref(false);

const villes = ref<Ville[]>([]);
// On ne peut pas envoyer un bagage vers la ville où l'on se trouve déjà.
const villesDestinationsPossibles = computed(() => villes.value.filter((v) => v.id !== config.agence?.ville_id));
const villeArriveeId = ref<number | null>(null);
const voyagesAgence = ref<VoyageOption[]>([]);
const voyageId = ref<number | null>(null);

// Client facultatif saisi au comptoir : prérempli depuis le ticket trouvé ou
// par recherche téléphone (comme le formulaire courrier), sinon saisie libre.
const client = reactive({ nom: '', prenoms: '', telephone: '' });
type ClientRecherche = { nom: string | null; prenoms: string | null };

watchDebounced(() => client.telephone, async (telephone) => {
    const telephoneRecherche = telephone.trim();
    if (!telephoneRecherche || telephoneRecherche.length < 3) return;

    try {
        const donnees = (await window.api.vente.rechercherClient(telephoneRecherche)) as ClientRecherche | null;
        if (client.telephone.trim() !== telephoneRecherche || !donnees) return;

        client.nom = donnees.nom ?? client.nom;
        client.prenoms = donnees.prenoms ?? client.prenoms;
    } catch {
        // Une panne de recherche ne doit pas bloquer la saisie manuelle.
    }
}, { debounce: 300 });

const montant = ref<number | null>(null);
const valeur = ref<number | null>(null);
const description = ref('');
const erreur = ref('');
const enCours = ref(false);
const recu = ref<{
    uuid: string;
    numero_bagage: string;
    numero_ticket: string | null;
    numero_place: number | null;
    reference: string;
    destination: string | null;
    voyage: string | null;
    client: string | null;
    client_telephone: string | null;
    valeur: number | null;
    montant: number;
    description: string | null;
    agence: string | null;
    agence_telephone: string | null;
    agent: string | null;
    created_at: string;
    suivi_url: string | null;
    compagnie: CompagnieLocale | null;
} | null>(null);
const modeImpression = ref<'tout' | 'recu' | 'talon'>('tout');
const confirmationOuverte = ref(false);
const { mode: modePaiement, telephone: telephonePaiement, numero: numeroPaiement, enLigne, complet: paiementComplet, reinitialiser: reinitialiserPaiement } = useModePaiement();
const suiviPaiements = ref<InstanceType<typeof PaiementMobile> | null>(null);
let intervalleVoyages: ReturnType<typeof setInterval> | null = null;

const destinationNom = computed(() => villes.value.find((v) => v.id === villeArriveeId.value)?.nom ?? null);
const voyageSelectionne = computed(() => voyagesAgence.value.find((v) => v.id === voyageId.value) ?? null);
const formatMontant = (m: number) => new Intl.NumberFormat('fr-FR').format(m) + ' FCFA';

const clientNomComplet = computed(() => {
    const saisie = `${client.prenoms} ${client.nom}`.trim();
    if (saisie) return saisie;
    return ticket.value ? `${ticket.value.client_prenoms ?? ''} ${ticket.value.client_nom ?? ''}`.trim() || 'Client anonyme' : '';
});

async function chargerVoyagesAgence() {
    if (!config.agence) {
        voyagesAgence.value = [];
        return;
    }

    try {
        await window.api.config.actualiserVoyagesServeurLocal(config.agence.id);
        voyagesAgence.value = await window.api.referentiel.voyagesDeAgence(config.agence.id);
    } catch {
        // En mode client, une coupure LAN ne doit pas vider la liste déjà chargée.
    }
}

onMounted(async () => {
    villes.value = await window.api.referentiel.villes();
    await chargerVoyagesAgence();
    intervalleVoyages = setInterval(() => {
        void chargerVoyagesAgence();
    }, 15000);
});

onUnmounted(() => {
    if (intervalleVoyages) {
        clearInterval(intervalleVoyages);
    }
});

async function rechercher() {
    erreur.value = '';
    rechercheEffectuee.value = true;
    villeArriveeId.value = null;
    voyageId.value = null;
    ticket.value = null;

    try {
        ticket.value = (await window.api.bagage.rechercherTicket(code.value.trim())) as TicketTrouve | null;
    } catch (e) {
        erreur.value = messageErreurInconnue(e, 'Impossible de synchroniser les tickets avec la caisse serveur.');
        return;
    }

    if (!ticket.value) {
        erreur.value = 'Aucun ticket ne correspond à ce code.';
        return;
    }

    villeArriveeId.value = ticket.value.ville_arrivee_id;
    voyageId.value = ticket.value.voyage_id;
    client.nom = ticket.value.client_nom ?? '';
    client.prenoms = ticket.value.client_prenoms ?? '';
    client.telephone = ticket.value.client_telephone ?? '';
}

function libelleVoyage(v: VoyageOption) {
    return `${v.date_depart} ${v.heure_depart} · ${v.itineraire_nom ?? ''}`;
}

function voyageRecu() {
    if (ticket.value) {
        return `${ticket.value.date_depart} à ${ticket.value.heure_depart}`;
    }

    const voyage = voyagesAgence.value.find((v) => v.id === voyageId.value);
    return voyage ? libelleVoyage(voyage) : null;
}

function resetSaisie() {
    code.value = '';
    ticket.value = null;
    rechercheEffectuee.value = false;
    villeArriveeId.value = null;
    voyageId.value = null;
    client.nom = '';
    client.prenoms = '';
    client.telephone = '';
    montant.value = null;
    valeur.value = null;
    description.value = '';
    erreur.value = '';
    confirmationOuverte.value = false;
    reinitialiserPaiement();
}

function demanderConfirmation() {
    telephonePaiement.value = client.telephone.trim() || ticket.value?.client_telephone || '';
    confirmationOuverte.value = true;
}

function resetTout() {
    resetSaisie();
    recu.value = null;
    modeImpression.value = 'tout';
    void chargerVoyagesAgence();
}

defineExpose({ resetTout });

type ResultatImpression = { ok: boolean; erreur?: string };

function messageErreurInconnue(e: unknown, defaut: string) {
    if (!(e instanceof Error)) return defaut;

    return e.message
        .replace(/^Error invoking remote method '[^']+': Error: /, '')
        .replace(/^Error invoking remote method "[^"]+": Error: /, '');
}

async function imprimer(partie: 'recu' | 'talon'): Promise<ResultatImpression> {
    modeImpression.value = partie;
    try {
        await nextTick();
        // Indispensable : sans cette attente, la premiere impression capture
        // une page pas encore mise en page et sort tronquee.
        await attendreRenduImpression();
        return await window.api.impression.imprimerRecu(hauteurZoneImpressionMm());
    } finally {
        modeImpression.value = 'tout';
    }
}

async function imprimerTalon() {
    if (!recu.value) return;

    erreur.value = '';

    try {
        const impression = await imprimer('talon');
        if (!impression.ok) {
            erreur.value = `Talon non imprimé : ${impression.erreur ?? 'Impression non confirmée par le système.'}`;
        }
    } catch (e) {
        erreur.value = `Talon non imprimé : ${messageErreurInconnue(e, "L'impression n'a pas pu être lancée.")}`;
    }
}

type Recu = NonNullable<typeof recu.value>;

/** Imprime le reçu et le talon, puis valide la vente. Une vente payée en ligne n'est jamais annulée. */
async function imprimerEtValider(nouveau: Recu, annulerSiEchec: boolean): Promise<boolean> {
    recu.value = nouveau;

    let impression: ResultatImpression;
    try {
        impression = await imprimer('recu');
    } catch (e) {
        impression = {
            ok: false,
            erreur: messageErreurInconnue(e, "L'impression n'a pas pu être lancée."),
        };
    }

    if (!impression.ok) {
        const motif = impression.erreur ?? 'Impression non confirmée par le système.';
        recu.value = null;

        if (!annulerSiEchec) {
            erreur.value = `Bagage ${nouveau.numero_bagage} payé mais non imprimé : ${motif}. Réessayez avec « Confirmer » sur la page Bagages.`;
            return false;
        }

        try {
            await window.api.bagage.annulerImpression(nouveau.uuid, motif);
            erreur.value = `Bagage ${nouveau.numero_bagage} annulé : ${motif}. La vente n'est pas comptabilisée.`;
        } catch (e) {
            erreur.value = `Impression non confirmée pour le bagage ${nouveau.numero_bagage}, mais l'annulation automatique a échoué : ${messageErreurInconnue(e, motif)}. Vérifiez avant de continuer.`;
        }

        return false;
    }

    // Le reçu client est sorti : le talon à coller sur le bagage part en
    // second job (l'imprimante coupe entre les deux). Son échec n'annule
    // pas l'enregistrement, on avertit simplement.
    try {
        await window.api.diagnostic?.log?.('info', 'Impression talon bagage automatique', {
            numero_bagage: nouveau.numero_bagage,
        });
        const talon = await imprimer('talon');
        if (!talon.ok) {
            erreur.value = `Le reçu est imprimé, mais le talon n'est pas sorti : ${talon.erreur ?? 'erreur inconnue'}. Utilisez « Réimprimer talon ».`;
        }
    } catch (e) {
        erreur.value = `Le reçu est imprimé, mais le talon n'est pas sorti : ${messageErreurInconnue(e, 'erreur inconnue')}. Utilisez « Réimprimer talon ».`;
    }

    const confirmation = await window.api.bagage.confirmerImpression(nouveau.uuid);
    if (!confirmation.ok) {
        erreur.value = confirmation.erreur
            ?? `Le reçu bagage ${nouveau.numero_bagage} a peut-être été imprimé, mais la validation locale a échoué. Vérifiez avant de continuer.`;
        return false;
    }

    return true;
}

function signaler(vendu: Recu, mode: 'especes' | 'mobile_money') {
    emit('enregistre', {
        uuid: vendu.uuid,
        numero_bagage: vendu.numero_bagage,
        heure: vendu.created_at.split(' ')[1],
        numero_ticket: vendu.numero_ticket,
        destination: vendu.destination,
        description: vendu.description,
        valeur: vendu.valeur,
        montant: vendu.montant,
        client: vendu.client,
        client_telephone: vendu.client_telephone,
        mode_paiement: mode,
    });
}

/** Le client a payé : on sort son reçu à partir de ce qui est enregistré sur le poste. */
async function imprimerPaye(uuid: string) {
    if (enCours.value) return;
    enCours.value = true;
    erreur.value = '';

    try {
        const details = (await window.api.bagage.details(uuid)) as Omit<Recu, 'reference' | 'suivi_url' | 'compagnie'> | null;
        if (!details) throw new Error('Bagage introuvable sur ce poste.');
        const paye: Recu = {
            ...details,
            reference: details.numero_ticket ? `Ticket ${details.numero_ticket}` : 'Sans ticket',
            created_at: dateHeureRecu(details.created_at),
            suivi_url: await construireLienSuiviDepuisPoste('bagage', details.numero_bagage, details.uuid),
            compagnie: config.compagnie,
        };
        if (await imprimerEtValider(paye, false)) signaler(paye, 'mobile_money');
    } catch (e) {
        erreur.value = messageErreurInconnue(e, "Le reçu n'a pas pu être imprimé. Réessayez.");
    } finally {
        await suiviPaiements.value?.recharger();
        enCours.value = false;
    }
}

onMounted(async () => {
    const uuid = props.aImprimer;
    if (!uuid) return;
    emit('imprime');
    // La fenêtre finit de s'ouvrir avant que l'imprimante ne la photographie.
    await new Promise((fin) => setTimeout(fin, 400));
    await imprimerPaye(uuid);
    // Venu de la liste d'attente : on y retourne. Une erreur, elle, reste affichée ici.
    if (!erreur.value) emit('fermer');
});

async function enregistrer() {
    if (!config.agence || !session.userId || montant.value === null) return;

    enCours.value = true;
    erreur.value = '';
    const agenceActuelle = config.agence;
    const userId = session.userId;
    const montantActuel = montant.value;
    const demande = {
        agenceId: agenceActuelle.id,
        code: code.value.trim() || null,
        ticketUuid: ticket.value?.uuid ?? null,
        ticketNumero: ticket.value?.numero_ticket ?? null,
        villeArriveeId: villeArriveeId.value,
        voyageId: voyageId.value,
        voyageUuid: ticket.value?.voyage_uuid ?? voyageSelectionne.value?.uuid ?? null,
        client: {
            nom: client.nom.trim() || null,
            prenoms: client.prenoms.trim() || null,
            telephone: client.telephone.trim() || null,
        },
        userId,
        agentId: session.agentId,
        description: description.value || null,
        valeur: valeur.value,
        montant: montantActuel,
    };

    try {
        if (enLigne.value) {
            // La fiche client garde ce numéro si elle n'en avait pas.
            demande.client.telephone ??= numeroPaiement.value;
            const lance = await window.api.paiement.lancer(demande, numeroPaiement.value, 'bagage');
            confirmationOuverte.value = false;
            if (!lance.ok) {
                erreur.value = lance.erreur ?? "Le paiement n'a pas pu être lancé.";
                return;
            }
            const { recu: enAttente } = lance.donnees as { recu: { uuid: string } };
            resetSaisie();
            await suiviPaiements.value?.suivre(enAttente.uuid);
            return;
        }

        const reponse = (await window.api.bagage.enregistrer(demande)) as { ok: boolean; bagage?: { uuid: string; numero_bagage: string; created_at: string }; erreur?: string };

        if (!reponse.ok || !reponse.bagage) {
            erreur.value = reponse.erreur ?? "L'enregistrement n'a pas abouti. Réessayez : aucune donnée n'a été perdue.";
            confirmationOuverte.value = false;
            return;
        }

        confirmationOuverte.value = false;

        const reference = ticket.value ? `Ticket ${ticket.value.numero_ticket}` : 'Sans ticket';
        const destination = villes.value.find((v) => v.id === villeArriveeId.value)?.nom ?? null;
        const suiviUrl = await construireLienSuiviDepuisPoste('bagage', reponse.bagage.numero_bagage, reponse.bagage.uuid);
        const dernierRecu: Recu = {
            uuid: reponse.bagage.uuid,
            numero_bagage: reponse.bagage.numero_bagage,
            numero_ticket: ticket.value?.numero_ticket ?? null,
            numero_place: ticket.value?.numero_place ?? null,
            reference,
            destination,
            voyage: voyageRecu(),
            client: clientNomComplet.value || null,
            client_telephone: client.telephone.trim() || ticket.value?.client_telephone || null,
            valeur: valeur.value,
            montant: montantActuel,
            description: description.value || null,
            agence: agenceActuelle.nom,
            agence_telephone: agenceActuelle.telephone,
            agent: session.nom || null,
            created_at: reponse.bagage.created_at,
            suivi_url: suiviUrl,
            compagnie: config.compagnie,
        };

        if (!await imprimerEtValider(dernierRecu, true)) return;

        signaler(dernierRecu, 'especes');
        resetSaisie();
    } catch (e) {
        erreur.value = messageErreurInconnue(e, "L'enregistrement n'a pas abouti. Réessayez : aucune donnée n'a été perdue.");
        confirmationOuverte.value = false;
    } finally {
        enCours.value = false;
    }
}
</script>

<template>
    <div class="relative flex min-h-0 flex-1 flex-col">
        <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6">
        <div class="rounded-[14px] border carte-douce p-5">
            <p class="mb-2 text-base font-semibold">Rechercher un ticket <span class="font-normal text-muted-foreground">(facultatif)</span></p>
            <div class="flex gap-2">
                <Input v-model="code" placeholder="Numéro de ticket" class="h-10 text-base" autofocus @keyup.enter="rechercher" />
                <Button variant="outline" @click="rechercher"><Search class="size-4" /> Rechercher</Button>
            </div>
            <p v-if="rechercheEffectuee && !ticket" class="mt-2 text-sm text-destructive">Aucun ticket ne correspond à ce code.</p>

            <div v-if="ticket" class="mt-3 grid grid-cols-2 gap-3 rounded-[14px] border carte-douce bg-muted/30 p-3 text-sm sm:grid-cols-4">
                <div>
                    <p class="text-muted-foreground">Client</p>
                    <p class="font-medium">{{ clientNomComplet }}</p>
                </div>
                <div>
                    <p class="text-muted-foreground">Destination</p>
                    <p class="font-medium">{{ ticket.ville_depart_nom }} → {{ ticket.ville_arrivee_nom }}</p>
                </div>
                <div>
                    <p class="text-muted-foreground">Voyage</p>
                    <p class="font-medium">{{ ticket.date_depart }} à {{ ticket.heure_depart }}</p>
                </div>
                <div>
                    <p class="text-muted-foreground">Place</p>
                    <p class="font-medium">N° {{ ticket.numero_place }}</p>
                </div>
            </div>
        </div>

        <div class="rounded-[14px] border carte-douce p-5">
            <p class="mb-2 text-base font-semibold">Client <span class="font-normal text-muted-foreground">(facultatif)</span></p>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div class="space-y-1.5">
                    <Label for="bagage_client_telephone">Téléphone</Label>
                    <Input id="bagage_client_telephone" v-model="client.telephone" class="h-10 text-base" />
                </div>
                <div class="space-y-1.5">
                    <Label for="bagage_client_nom">Nom</Label>
                    <Input id="bagage_client_nom" v-model="client.nom" class="h-10 text-base" />
                </div>
                <div class="space-y-1.5">
                    <Label for="bagage_client_prenoms">Prénoms</Label>
                    <Input id="bagage_client_prenoms" v-model="client.prenoms" class="h-10 text-base" />
                </div>
            </div>
            <p class="mt-2 text-xs text-muted-foreground">Prérempli depuis le ticket ou par téléphone si le client est déjà connu.</p>
        </div>

        <div class="rounded-[14px] border carte-douce p-5">
            <p class="mb-3 text-base font-semibold">Destination et voyage</p>
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div class="space-y-1.5">
                    <Label>Destination</Label>
                    <Select v-model="villeArriveeId">
                        <SelectTrigger class="h-10 w-full"><SelectValue placeholder="Choisir une ville" /></SelectTrigger>
                        <SelectContent>
                            <SelectItem v-for="v in villesDestinationsPossibles" :key="v.id" :value="v.id">{{ v.nom }}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div class="space-y-1.5">
                    <Label>Voyage de départ</Label>
                    <Select v-model="voyageId">
                        <SelectTrigger class="h-10 w-full"><SelectValue placeholder="Aucun voyage précis" /></SelectTrigger>
                        <SelectContent>
                            <SelectItem v-for="v in voyagesAgence" :key="v.id" :value="v.id">{{ libelleVoyage(v) }}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>
        </div>

        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div class="space-y-1.5">
                <Label>Valeur déclarée (FCFA)</Label>
                <Input v-model.number="valeur" type="number" min="0" step="50" class="h-10 text-base" />
            </div>
            <div class="space-y-1.5">
                <Label>Montant à payer</Label>
                <Input v-model.number="montant" type="number" min="0" class="h-10 text-base" />
            </div>
            <div class="space-y-1.5 sm:col-span-2">
                <Label>Description du contenu (facultatif)</Label>
                <Input v-model="description" class="h-10 text-base" />
            </div>
        </div>

        <ChoixModePaiement v-model="modePaiement" />

        <div v-if="recu" class="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border carte-douce border-primary/30 bg-primary/5 p-4">
            <div>
                <p class="text-sm font-semibold">Dernier bagage enregistré : {{ recu.numero_bagage }}</p>
                <p class="text-sm text-muted-foreground">
                    {{ recu.numero_ticket ? `Ticket ${recu.numero_ticket}` : 'Sans ticket' }}
                    <span v-if="recu.destination"> · {{ recu.destination }}</span>
                </p>
            </div>
            <Button variant="outline" @click="imprimerTalon">
                <Printer />
                Réimprimer talon
            </Button>
        </div>
        </div>

        <p v-if="erreur" class="mx-6 mb-3 shrink-0 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{{ erreur }}</p>

        <!-- Barre d'actions fixe : hors de la zone qui défile. -->
        <div class="flex shrink-0 justify-end gap-2 border-t bg-background px-6 py-3">
            <Button variant="outline" @click="emit('fermer')">Fermer</Button>
            <Button :disabled="montant === null || enCours" @click="demanderConfirmation">
                {{ enCours ? 'Enregistrement…' : enLigne ? 'Enregistrer et faire payer' : 'Enregistrer et imprimer' }}
            </Button>
        </div>
    </div>

    <!-- Confirmation avant d'enregistrer : récapitulatif du montant encaissé. -->
    <Dialog v-model:open="confirmationOuverte">
        <DialogContent class="sm:max-w-md">
            <DialogHeader>
                <DialogTitle>Confirmer l'enregistrement du bagage ?</DialogTitle>
                <DialogDescription>Vérifiez les informations avant {{ enLigne ? 'de lancer le paiement' : "d'imprimer le reçu" }}.</DialogDescription>
            </DialogHeader>

            <div class="space-y-1.5 rounded-[14px] border carte-douce bg-muted/30 p-3 text-sm">
                <div class="flex justify-between">
                    <span class="text-muted-foreground">Ticket</span>
                    <span class="font-medium">{{ ticket ? ticket.numero_ticket : 'Sans ticket' }}</span>
                </div>
                <div v-if="clientNomComplet" class="flex justify-between">
                    <span class="text-muted-foreground">Client</span>
                    <span class="font-medium">{{ clientNomComplet }}</span>
                </div>
                <div v-if="destinationNom" class="flex justify-between">
                    <span class="text-muted-foreground">Destination</span>
                    <span class="font-medium">{{ destinationNom }}</span>
                </div>
                <div v-if="description" class="flex justify-between">
                    <span class="text-muted-foreground">Contenu</span>
                    <span class="font-medium">{{ description }}</span>
                </div>
                <div v-if="valeur !== null" class="flex justify-between">
                    <span class="text-muted-foreground">Valeur déclarée</span>
                    <span class="font-medium">{{ formatMontant(valeur) }}</span>
                </div>
                <div class="flex justify-between border-t pt-1.5">
                    <span class="font-medium">Montant à encaisser</span>
                    <span class="text-lg font-bold">{{ formatMontant(montant ?? 0) }}</span>
                </div>
            </div>

            <NumeroPaiement v-if="enLigne" v-model="telephonePaiement" />

            <DialogFooter class="gap-2">
                <Button variant="outline" @click="confirmationOuverte = false">
                    <X />
                    Fermer
                </Button>
                <Button :disabled="enCours || !paiementComplet" @click="enregistrer">
                    <Spinner v-if="enCours" />
                    <Check v-else />
                    {{ enCours ? 'Enregistrement…' : enLigne ? 'Lancer le paiement' : 'Confirmer' }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>

    <PaiementMobile
        v-if="session.userId"
        ref="suiviPaiements"
        module="bagage"
        :user-id="session.userId"
        :impression-en-cours="enCours"
        @imprimer="imprimerPaye"
    />

    <div class="zone-impression hidden print:block">
        <BagageRecu v-if="recu" :recu="recu" :mode="modeImpression" />
    </div>
</template>

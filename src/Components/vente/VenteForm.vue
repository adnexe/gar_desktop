<script setup lang="ts">
import { watchDebounced } from '@vueuse/core';
import { Armchair, Banknote, Check, MapPin, RotateCcw, Smartphone, Ticket, User, Wallet, X } from '@lucide/vue';
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import PaiementMobile from '@/Components/vente/PaiementMobile.vue';
import SeatMap from '@/Components/vente/SeatMap.vue';
import TicketRecu, { type Recu } from '@/Components/vente/TicketRecu.vue';
import { Badge } from '@/Components/ui/badge';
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
import { attendreRenduImpression, hauteurZoneImpressionMm } from '@/lib/impression';
import { construireLienSuiviDepuisPoste } from '@/lib/suiviPublic';
import { useSessionStore } from '@/Stores/session';
import type { VenteDuJour } from '@/types/vente';

type VilleOption = { id: number; nom: string };

type VoyageDisponible = {
    id: number;
    uuid: string;
    date_depart: string;
    heure_depart: string;
    numero_depart: number;
    itineraire: string | null;
    vehicule_immatriculation: string;
    nombre_places: number;
    disposition_sieges: string | null;
    chauffeur: string | null;
    places_occupees: number[];
    premiere_place_libre: number | null;
};

const props = defineProps<{
    agenceId: number | null;
    villeDepartId: number | null;
    villes: VilleOption[];
    /** Billet dont le paiement vient d'être confirmé depuis la page des ventes. */
    aImprimer?: string | null;
}>();

const emit = defineEmits<{
    vendu: [vente: VenteDuJour];
    fermer: [];
    imprime: [];
}>();

const session = useSessionStore();

// Mobile money : le client paie sur son téléphone avant que le billet ne sorte.
const MODES_PAIEMENT = [
    { code: 'especes', libelle: 'Espèces', icone: Banknote, teinte: 'text-emerald-600 dark:text-emerald-400' },
    { code: 'mobile_money', libelle: 'Mobile money', icone: Smartphone, teinte: 'text-orange-600 dark:text-orange-400' },
] as const;
const modePaiement = ref<(typeof MODES_PAIEMENT)[number]['code']>('especes');
// Le numéro qui paie : repris de la fiche du client, sinon demandé avant de lancer.
const telephonePaiement = ref('');
const numeroPaiement = computed(() => {
    const chiffres = telephonePaiement.value.replace(/\D/g, '');

    return chiffres.length > 10 ? chiffres.slice(-10) : chiffres;
});
const suiviPaiements = ref<InstanceType<typeof PaiementMobile> | null>(null);

const villeArriveeId = ref<number | null>(null);
const rechercheVille = ref('');

type GrilleTarif = {
    ordinaire: { aller: number | null; aller_retour: number | null };
    vip: { aller: number | null; aller_retour: number | null };
};

const chargementVoyages = ref(false);
const messageAucunVoyage = ref<string | null>(null);
const trajetActuel = ref<{ id: number; nom: string | null } | null>(null);
const tarifActuel = ref<GrilleTarif | null>(null);
const voyagesDisponibles = ref<VoyageDisponible[]>([]);

const voyageSelectionne = ref<VoyageDisponible | null>(null);
const typeBillet = ref<'aller' | 'aller_retour'>('aller');
const tarification = ref<'ordinaire' | 'vip'>('ordinaire');
// Champs vides par défaut (pas de "0" préaffiché) : plus rapide à saisir,
// pas besoin d'effacer le zéro avant de taper. `valeur*` donne toujours un
// nombre exploitable pour les calculs, même quand le champ est vide.
const timbre = ref<number | ''>('');
const timbreValeur = computed(() => Number(timbre.value) || 0);
// Commission due à un courtier ayant envoyé le client : saisie manuelle,
// facultative, n'entre pas dans le total à payer par le client.
const commission = ref<number | ''>('');
const commissionValeur = computed(() => Number(commission.value) || 0);
const placeSelectionnee = ref<number | null>(null);
const confirmationOuverte = ref(false);
// Passe à true après la première vente : le formulaire n'est pas réinitialisé
// (pour pouvoir réimprimer ou revendre), le bouton devient « Vendre à nouveau ».
const venteEffectuee = ref(false);

const client = reactive({
    nom: '',
    prenoms: '',
    telephone: '',
    cni: '',
});

type ClientRecherche = {
    telephone?: string | null;
    nom: string | null;
    prenoms: string | null;
    cni: string | null;
};

const clientRempliAuto = ref<{ telephone: string; nom: string; prenoms: string; cni: string } | null>(null);
let sequenceRechercheClient = 0;

const enVente = ref(false);
const erreur = ref<string | null>(null);
const recus = ref<Recu[]>([]);

const villesAffichables = computed(() => {
    const terme = rechercheVille.value.trim().toLowerCase();

    return props.villes
        .filter((v) => v.id !== props.villeDepartId)
        .filter((v) => !terme || v.nom.toLowerCase().includes(terme));
});

// Grille active selon la tarification choisie (ordinaire par défaut).
const grilleActive = computed(() => tarifActuel.value?.[tarification.value] ?? null);

const vipDisponible = computed(() => (tarifActuel.value?.vip.aller ?? 0) > 0);
const allerRetourDisponible = computed(() => (grilleActive.value?.aller_retour ?? 0) > 0);

const prixAffiche = computed(() => {
    if (!grilleActive.value) return 0;

    return (typeBillet.value === 'aller' ? grilleActive.value.aller : grilleActive.value.aller_retour) ?? 0;
});

// Si la grille choisie ne propose pas l'option, on retombe sur un choix valide.
watch([tarification, tarifActuel], () => {
    if (tarification.value === 'vip' && !vipDisponible.value) {
        tarification.value = 'ordinaire';
    }

    if (typeBillet.value === 'aller_retour' && !allerRetourDisponible.value) {
        typeBillet.value = 'aller';
    }
});

const totalAPayer = computed(() => prixAffiche.value + timbreValeur.value);

const peutVendre = computed(() =>
    !!props.agenceId &&
    !!voyageSelectionne.value &&
    !!trajetActuel.value &&
    !!placeSelectionnee.value &&
    !enVente.value,
);

async function chargerVoyages() {
    voyageSelectionne.value = null;
    placeSelectionnee.value = null;
    voyagesDisponibles.value = [];
    trajetActuel.value = null;
    tarifActuel.value = null;
    typeBillet.value = 'aller';
    tarification.value = 'ordinaire';
    messageAucunVoyage.value = null;
    // Changer de destination invalide le dernier ticket imprimable.
    recus.value = [];
    venteEffectuee.value = false;

    if (!props.agenceId || !props.villeDepartId || !villeArriveeId.value) return;

    chargementVoyages.value = true;

    try {
        const data = (await window.api.vente.rechercherVoyages({
            agenceId: props.agenceId,
            villeDepartId: props.villeDepartId,
            villeArriveeId: villeArriveeId.value,
        })) as { trajet: { id: number; nom: string | null } | null; tarif: GrilleTarif | null; voyages: VoyageDisponible[]; message: string | null };

        const voyagesNonPasses = data.voyages.filter(voyageNonPasse);

        trajetActuel.value = data.trajet;
        tarifActuel.value = data.tarif;
        voyagesDisponibles.value = voyagesNonPasses;

        if (voyagesNonPasses.length === 0) {
            messageAucunVoyage.value = data.message ?? "Aucun voyage programmé à partir d'aujourd'hui pour cette destination.";
        }
    } catch (e) {
        erreur.value = messageErreurInconnue(e, 'Impossible de récupérer les voyages de la caisse serveur.');
        messageAucunVoyage.value = 'Connexion à la caisse serveur indisponible.';
    } finally {
        chargementVoyages.value = false;
    }
}

function selectionnerVille(id: number) {
    villeArriveeId.value = id;
    chargerVoyages();
}

// Évite de recréer un client à chaque vente : si le téléphone correspond
// à une fiche existante, ses informations sont proposées automatiquement.
function retirerAncienClientAuto(telephone: string) {
    const ancien = clientRempliAuto.value;
    if (!ancien || ancien.telephone === telephone) return;

    if (client.nom === ancien.nom) client.nom = '';
    if (client.prenoms === ancien.prenoms) client.prenoms = '';
    if (client.cni === ancien.cni) client.cni = '';
    clientRempliAuto.value = null;
}

function appliquerClientTrouve(donnees: ClientRecherche, telephone: string) {
    client.nom = donnees.nom ?? '';
    client.prenoms = donnees.prenoms ?? '';
    client.cni = donnees.cni ?? '';
    clientRempliAuto.value = {
        telephone,
        nom: client.nom,
        prenoms: client.prenoms,
        cni: client.cni,
    };
}

watchDebounced(
    () => client.telephone,
    async (telephone) => {
        const telephoneRecherche = telephone.trim();
        const sequence = ++sequenceRechercheClient;
        retirerAncienClientAuto(telephoneRecherche);

        if (!telephoneRecherche || telephoneRecherche.length < 3) return;

        try {
            const donnees = (await window.api.vente.rechercherClient(telephoneRecherche)) as ClientRecherche | null;
            const rechercheToujoursCourante = sequence === sequenceRechercheClient && client.telephone.trim() === telephoneRecherche;
            if (!rechercheToujoursCourante) return;

            if (donnees) {
                appliquerClientTrouve(donnees, telephoneRecherche);
            } else {
                clientRempliAuto.value = null;
            }
        } catch (e) {
            if (sequence === sequenceRechercheClient) {
                clientRempliAuto.value = null;
                erreur.value = messageErreurInconnue(e, 'Impossible de synchroniser le client avec la caisse serveur.');
            }
        }
    },
    { debounce: 300 },
);

function selectionnerVoyage(voyageId: number | null) {
    const voyage = voyagesDisponibles.value.find((v) => v.id === voyageId) ?? null;
    voyageSelectionne.value = voyage;
    placeSelectionnee.value = voyage?.premiere_place_libre ?? null;
}

const voyageIdSelectionne = computed<number | null>({
    get: () => voyageSelectionne.value?.id ?? null,
    set: (id) => selectionnerVoyage(id),
});

const numeroDepartLabel = (numero: number) => (numero === 1 ? '1er départ' : `${numero}e départ`);

function dateDuJour() {
    const maintenant = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');

    return `${maintenant.getFullYear()}-${pad(maintenant.getMonth() + 1)}-${pad(maintenant.getDate())}`;
}

function dateComparable(date: string) {
    const valeur = date.trim();
    const iso = valeur.match(/^(\d{4})-(\d{2})-(\d{2})/);

    if (iso) {
        return `${iso[1]}-${iso[2]}-${iso[3]}`;
    }

    const fr = valeur.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);

    if (fr) {
        return `${fr[3]}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}`;
    }

    const parsed = new Date(valeur);
    if (Number.isNaN(parsed.getTime())) {
        return null;
    }

    const pad = (n: number) => String(n).padStart(2, '0');

    return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`;
}

function voyageNonPasse(voyage: VoyageDisponible) {
    const depart = dateComparable(voyage.date_depart);

    return depart !== null && depart >= dateDuJour();
}

function formatDateAffichee(date: string) {
    const [annee, mois, jour] = date.slice(0, 10).split('-');

    return annee && mois && jour ? `${jour}/${mois}/${annee}` : date;
}

const libelleVoyage = (voyage: VoyageDisponible) =>
    `${formatDateAffichee(voyage.date_depart)} · ${voyage.heure_depart} · ${numeroDepartLabel(voyage.numero_depart)} · ${voyage.itineraire ?? ''} · ${voyage.vehicule_immatriculation} · ${voyage.places_occupees.length}/${voyage.nombre_places} places`;

function resetTout() {
    villeArriveeId.value = null;
    rechercheVille.value = '';
    voyagesDisponibles.value = [];
    voyageSelectionne.value = null;
    trajetActuel.value = null;
    tarifActuel.value = null;
    typeBillet.value = 'aller';
    tarification.value = 'ordinaire';
    modePaiement.value = 'especes';
    timbre.value = '';
    commission.value = '';
    placeSelectionnee.value = null;
    messageAucunVoyage.value = null;
    client.nom = '';
    client.prenoms = '';
    client.telephone = '';
    client.cni = '';
    clientRempliAuto.value = null;
    sequenceRechercheClient++;
    erreur.value = null;
    recus.value = [];
    confirmationOuverte.value = false;
    venteEffectuee.value = false;
}

defineExpose({ resetTout });

function annuler() {
    resetTout();
    emit('fermer');
}

type ResultatImpression = { ok: boolean; erreur?: string };

function messageErreurInconnue(erreur: unknown, defaut: string) {
    if (!(erreur instanceof Error)) return defaut;

    return erreur.message
        .replace(/^Error invoking remote method '[^']+': Error: /, '')
        .replace(/^Error invoking remote method "[^"]+": Error: /, '');
}

// Ticket et talon partent en deux jobs séparés : l'imprimante coupe entre
// les deux, le talon de contrôle n'est plus collé au ticket du client.
const partieImpression = ref<'tout' | 'ticket' | 'talon'>('tout');

async function imprimer(partie: 'ticket' | 'talon'): Promise<ResultatImpression> {
    partieImpression.value = partie;
    try {
        await nextTick();
        // Indispensable : sans cette attente, la premiere impression capture
        // une page pas encore mise en page et sort tronquee.
        await attendreRenduImpression();
        return await window.api.impression.imprimerTicket(hauteurZoneImpressionMm());
    } finally {
        partieImpression.value = 'tout';
    }
}

function demanderConfirmation() {
    telephonePaiement.value = client.telephone.trim();
    confirmationOuverte.value = true;
}

/** Imprime ticket et talon, puis valide la vente. */
async function imprimerEtValider(recu: Recu, annulerSiEchec: boolean): Promise<boolean> {
    const suiviUrl = await construireLienSuiviDepuisPoste('ticket', recu.numero, recu.uuid);
    recus.value = [{ ...recu, suivi_url: suiviUrl }];

    let impression: ResultatImpression;
    try {
        impression = await imprimer('ticket');
    } catch (e) {
        impression = { ok: false, erreur: messageErreurInconnue(e, "L'impression n'a pas pu être lancée.") };
    }

    if (!impression.ok) {
        const motif = impression.erreur ?? 'Impression non confirmée par le système.';
        recus.value = [];

        // Un billet déjà payé ne s'annule pas : on le réimprimera.
        if (!annulerSiEchec) {
            erreur.value = `Billet ${recu.numero} payé mais pas imprimé : ${motif}. Réimprimez-le depuis « Mobile money en attente ».`;
            return false;
        }

        try {
            await window.api.vente.annulerImpression(recu.uuid, motif);
            erreur.value = `Ticket ${recu.numero} annulé : ${motif}. La vente n'est pas comptabilisée.`;
        } catch (e) {
            erreur.value = `Impression non confirmée pour le ticket ${recu.numero}, mais l'annulation automatique a échoué : ${messageErreurInconnue(e, motif)}. Vérifiez avant de revendre la place.`;
        }

        return false;
    }

    // Le ticket client est sorti : le talon part en second job (coupe entre
    // les deux). Son échec n'annule pas la vente, on avertit simplement.
    try {
        const talon = await imprimer('talon');
        if (!talon.ok) {
            erreur.value = `Le ticket est imprimé, mais le talon de contrôle n'est pas sorti : ${talon.erreur ?? 'erreur inconnue'}.`;
        }
    } catch (e) {
        erreur.value = `Le ticket est imprimé, mais le talon de contrôle n'est pas sorti : ${messageErreurInconnue(e, 'erreur inconnue')}.`;
    }

    const confirmationImpression = await window.api.vente.confirmerImpression(recu.uuid);
    if (!confirmationImpression.ok) {
        erreur.value = confirmationImpression.erreur
            ?? `Le ticket ${recu.numero} a peut-être été imprimé, mais la validation locale a échoué. Vérifiez avant de revendre la place.`;
        return false;
    }

    return true;
}

function signalerVente(recu: Recu & { commission?: number; client_telephone?: string | null; mode_paiement?: 'especes' | 'mobile_money' }, trajet: string) {
    emit('vendu', {
        uuid: recu.uuid,
        numero_ticket: recu.numero,
        heure: recu.created_at.split(' ')[1],
        trajet,
        numero_place: recu.numero_place,
        type_billet: recu.type_billet,
        montant: recu.montant,
        timbre: recu.timbre,
        commission: recu.commission ?? 0,
        total: recu.total,
        client: recu.client,
        client_telephone: recu.client_telephone ?? null,
        mode_paiement: recu.mode_paiement ?? 'especes',
    });
}

/** Le client a payé : on sort son billet. */
async function imprimerBilletPaye(uuid: string) {
    if (enVente.value) return;
    enVente.value = true;
    erreur.value = null;

    try {
        const reponse = await window.api.paiement.recu(uuid);
        if (!reponse.ok) throw new Error(reponse.erreur);
        const recu = reponse.donnees as Recu;
        if (await imprimerEtValider(recu, false)) {
            signalerVente(recu, `${recu.ville_depart} - ${recu.ville_arrivee}`);
        }
    } catch (e) {
        erreur.value = messageErreurInconnue(e, "Le billet n'a pas pu être imprimé. Réessayez.");
    } finally {
        await suiviPaiements.value?.recharger();
        enVente.value = false;
    }
}

onMounted(async () => {
    const uuid = props.aImprimer;
    if (!uuid) return;
    emit('imprime');
    // La fenêtre finit de s'ouvrir avant que l'imprimante ne la photographie.
    await new Promise((fin) => setTimeout(fin, 400));
    await imprimerBilletPaye(uuid);
    // Venu de la page des ventes : on y retourne. Une erreur, elle, reste affichée ici.
    if (!erreur.value) emit('fermer');
});

function placesLiberees() {
    if (voyageSelectionne.value) chargerVoyagesConservantSelection(voyageSelectionne.value.id);
}

/**
 * Enregistre la vente (après confirmation) puis imprime le ticket.
 * Le formulaire n'est PAS réinitialisé : on peut réimprimer le dernier
 * ticket, ou revendre directement (place suivante attribuée d'office).
 * « Nouveau ticket » remet le formulaire à zéro pour un autre client.
 */
async function vendre() {
    if (!peutVendre.value || !voyageSelectionne.value || !trajetActuel.value || !props.agenceId) return;

    enVente.value = true;
    erreur.value = null;
    const idVoyageCourant = voyageSelectionne.value.id;
    const demande = {
        agenceId: props.agenceId,
        voyageId: voyageSelectionne.value.id,
        trajetId: trajetActuel.value.id,
        agentId: session.agentId,
        userId: session.userId,
        typeBillet: typeBillet.value,
        tarification: tarification.value,
        numeroPlace: placeSelectionnee.value,
        timbre: timbreValeur.value,
        commission: commissionValeur.value,
        client: { telephone: client.telephone || null, nom: client.nom || null, prenoms: client.prenoms || null, cni: client.cni || null },
    };

    try {
        if (modePaiement.value === 'mobile_money') {
            // La fiche client garde ce numéro si elle n'en avait pas.
            demande.client.telephone ??= numeroPaiement.value;
            const reponse = await window.api.paiement.lancer(demande, numeroPaiement.value);
            confirmationOuverte.value = false;
            if (!reponse.ok) {
                erreur.value = reponse.erreur ?? "Le paiement n'a pas pu être lancé.";
                return;
            }
            const { recu } = reponse.donnees as { recu: Recu };
            modePaiement.value = 'especes';
            await chargerVoyagesConservantSelection(idVoyageCourant);
            await suiviPaiements.value?.suivre(recu.uuid);
            return;
        }

        const reponse = (await window.api.vente.vendre(demande)) as { ok: boolean; ticket?: Recu; erreur?: string };

        if (!reponse.ok || !reponse.ticket) {
            erreur.value = reponse.erreur ?? "La vente n'a pas pu être enregistrée. Réessayez : aucune donnée n'a été perdue.";
            confirmationOuverte.value = false;
            return;
        }

        confirmationOuverte.value = false;

        if (!await imprimerEtValider(reponse.ticket, true)) {
            await chargerVoyagesConservantSelection(idVoyageCourant);
            return;
        }

        if (!voyageSelectionne.value?.places_occupees.includes(reponse.ticket.numero_place)) {
            voyageSelectionne.value?.places_occupees.push(reponse.ticket.numero_place);
        }

        signalerVente(reponse.ticket, trajetActuel.value.nom ?? '');

        // Le formulaire reste tel quel ; la prochaine place libre est déjà
        // sélectionnée pour une éventuelle revente immédiate.
        venteEffectuee.value = true;
        await chargerVoyagesConservantSelection(idVoyageCourant);
    } catch (e) {
        erreur.value = messageErreurInconnue(e, "Une erreur est survenue pendant la vente. Réessayez : aucune donnée n'a été perdue.");
    } finally {
        enVente.value = false;
    }
}

// Recharge la liste des voyages (places à jour) sans réinitialiser le reste du formulaire.
async function chargerVoyagesConservantSelection(voyageId: number) {
    if (!props.agenceId || !props.villeDepartId || !villeArriveeId.value) return;

    const data = (await window.api.vente.rechercherVoyages({
        agenceId: props.agenceId,
        villeDepartId: props.villeDepartId,
        villeArriveeId: villeArriveeId.value,
    })) as { voyages: VoyageDisponible[] };

    const voyagesNonPasses = data.voyages.filter(voyageNonPasse);

    voyagesDisponibles.value = voyagesNonPasses;
    const voyage = voyagesNonPasses.find((v) => v.id === voyageId) ?? null;
    voyageSelectionne.value = voyage;
    placeSelectionnee.value = voyage?.premiere_place_libre ?? null;
}

/** Remet le formulaire à zéro pour un nouveau client (la fenêtre reste ouverte). */
function nouveauTicket() {
    resetTout();
}

const formatMontant = (montant: number) => new Intl.NumberFormat('fr-FR').format(montant);
</script>

<template>
    <div class="flex min-h-0 flex-1 flex-col">
        <p v-if="erreur" class="mx-6 mt-4 shrink-0 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {{ erreur }}
        </p>

        <!-- Zone des 3 colonnes : hauteur fixe, chacune scrolle indépendamment. -->
        <div class="grid min-h-0 flex-1 grid-cols-1 gap-4 px-6 py-4 lg:grid-cols-[230px_1fr_320px]">
            <!-- Colonne gauche : destinations -->
            <section class="flex min-h-0 min-w-0 flex-col rounded-[14px] border carte-douce">
                <p class="shrink-0 flex items-center gap-2 rounded-t-[13px] border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
                    <MapPin class="size-4" /> Destinations
                </p>
                <div class="shrink-0 p-2">
                    <Input
                        v-model="rechercheVille"
                        placeholder="Rechercher une ville..."
                        class="h-8"
                    />
                </div>
                <div class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2">
                    <button
                        v-for="ville in villesAffichables"
                        :key="ville.id"
                        type="button"
                        class="rounded-md px-3 py-1.5 text-left text-sm transition-colors"
                        :class="villeArriveeId === ville.id
                            ? 'bg-primary font-medium text-primary-foreground'
                            : 'hover:bg-muted'"
                        @click="selectionnerVille(ville.id)"
                    >
                        {{ ville.nom }}
                    </button>
                    <p v-if="villesAffichables.length === 0" class="px-3 py-2 text-sm text-muted-foreground">
                        Aucune ville trouvée.
                    </p>
                </div>
            </section>

            <!-- Colonne du milieu : client + départ (défilement indépendant) -->
            <div class="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto pr-1">
                <section class="rounded-[14px] border carte-douce">
                    <p class="flex items-center gap-2 rounded-t-[13px] border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
                        <User class="size-4" /> Informations du client
                        <span class="font-normal text-muted-foreground">(facultatif)</span>
                    </p>
                    <div class="grid grid-cols-2 gap-3 p-4">
                        <div class="grid gap-1.5">
                            <Label for="client_telephone">Téléphone</Label>
                            <Input id="client_telephone" v-model="client.telephone" placeholder="Ex : 0102030405" />
                        </div>
                        <div class="grid gap-1.5">
                            <Label for="client_nom">Nom</Label>
                            <Input id="client_nom" v-model="client.nom" />
                        </div>
                        <div class="grid gap-1.5">
                            <Label for="client_prenoms">Prénoms</Label>
                            <Input id="client_prenoms" v-model="client.prenoms" />
                        </div>
                        <div class="grid gap-1.5">
                            <Label for="client_cni">CNI <span class="text-muted-foreground">(facultatif)</span></Label>
                            <Input id="client_cni" v-model="client.cni" placeholder="N° carte nationale d'identité" />
                        </div>
                    </div>
                </section>

                <section class="rounded-[14px] border carte-douce">
                    <p class="flex items-center gap-2 rounded-t-[13px] border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
                        <Ticket class="size-4" /> Départ
                    </p>
                    <div class="flex flex-col gap-3 p-4">
                        <div v-if="trajetActuel" class="flex items-center justify-between">
                            <Badge variant="secondary">Trajet : {{ trajetActuel.nom }}</Badge>
                            <Badge v-if="placeSelectionnee" variant="default">
                                Siège N° {{ placeSelectionnee }}
                            </Badge>
                        </div>

                        <p v-if="!villeArriveeId" class="text-sm text-muted-foreground">
                            Choisissez une ville de destination à gauche.
                        </p>
                        <p v-else-if="chargementVoyages" class="flex items-center gap-2 text-sm text-muted-foreground">
                            <Spinner />
                            Chargement des voyages...
                        </p>
                        <p v-else-if="messageAucunVoyage" class="text-sm text-muted-foreground">
                            {{ messageAucunVoyage }}
                        </p>

                        <div v-else class="grid min-w-0 gap-1.5">
                            <Label>Voyage</Label>
                            <Select v-model="voyageIdSelectionne">
                                <SelectTrigger class="h-10 w-full min-w-0 max-w-full overflow-hidden *:data-[slot=select-value]:block *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:flex-1 *:data-[slot=select-value]:truncate">
                                    <SelectValue placeholder="Choisir un voyage" />
                                </SelectTrigger>
                                <SelectContent class="w-[var(--reka-select-trigger-width)] max-w-[min(42rem,calc(100vw-2rem))]">
                                    <SelectItem
                                        v-for="voyage in voyagesDisponibles"
                                        :key="voyage.id"
                                        :value="voyage.id"
                                        class="items-start whitespace-normal pr-8 leading-snug [&_[data-slot=select-item-text]]:block [&_[data-slot=select-item-text]]:min-w-0 [&_[data-slot=select-item-text]]:whitespace-normal"
                                    >
                                        {{ libelleVoyage(voyage) }}
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <!-- Récapitulatif du voyage choisi : les infos clés en évidence. -->
                        <div
                            v-if="voyageSelectionne"
                            class="grid grid-cols-2 gap-x-4 gap-y-2 rounded-[14px] border carte-douce border-primary/30 bg-primary/5 p-3 text-sm sm:grid-cols-3"
                        >
                            <div>
                                <p class="text-xs text-muted-foreground">Date</p>
                                <p class="font-semibold">{{ formatDateAffichee(voyageSelectionne.date_depart) }}</p>
                            </div>
                            <div>
                                <p class="text-xs text-muted-foreground">Heure</p>
                                <p class="font-semibold">
                                    {{ voyageSelectionne.heure_depart }}
                                    <span class="font-normal text-muted-foreground">
                                        ({{ numeroDepartLabel(voyageSelectionne.numero_depart) }})
                                    </span>
                                </p>
                            </div>
                            <div>
                                <p class="text-xs text-muted-foreground">Itinéraire</p>
                                <p class="font-semibold">{{ voyageSelectionne.itineraire }}</p>
                            </div>
                            <div>
                                <p class="text-xs text-muted-foreground">Bus</p>
                                <p class="font-semibold">{{ voyageSelectionne.vehicule_immatriculation }}</p>
                            </div>
                            <div>
                                <p class="text-xs text-muted-foreground">Chauffeur</p>
                                <p class="font-semibold">{{ voyageSelectionne.chauffeur ?? '—' }}</p>
                            </div>
                            <div>
                                <p class="text-xs text-muted-foreground">Places restantes</p>
                                <p class="font-semibold">
                                    {{ voyageSelectionne.nombre_places - voyageSelectionne.places_occupees.length }}
                                    / {{ voyageSelectionne.nombre_places }}
                                </p>
                            </div>
                        </div>
                    </div>
                </section>

                <section class="rounded-[14px] border carte-douce">
                    <p class="flex items-center gap-2 rounded-t-[13px] border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
                        <Banknote class="size-4" /> Tarif
                    </p>
                    <div class="flex flex-col gap-3 p-4">
                        <div class="grid gap-1.5">
                            <Label>Tarification</Label>
                            <Select v-model="tarification">
                                <SelectTrigger class="w-full">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="ordinaire">Ordinaire</SelectItem>
                                    <SelectItem value="vip" :disabled="!!tarifActuel && !vipDisponible">
                                        VIP{{ tarifActuel && !vipDisponible ? ' (non défini pour ce trajet)' : '' }}
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div role="radiogroup" aria-label="Type de billet" class="grid grid-cols-2 gap-3">
                            <label
                                class="relative flex flex-col items-center justify-center gap-0.5 rounded-[12px] border px-3 py-2.5 text-center text-sm transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50 cursor-pointer"
                                :class="typeBillet === 'aller' ? 'border-primary bg-primary/5 font-medium' : 'text-muted-foreground hover:bg-muted/40'"
                            >
                                <input v-model="typeBillet" type="radio" value="aller" class="sr-only" />
                                Aller simple
                                <span v-if="grilleActive" class="font-semibold text-foreground">
                                    {{ formatMontant(grilleActive.aller ?? 0) }} FCFA
                                </span>
                            </label>
                            <label
                                class="relative flex flex-col items-center justify-center gap-0.5 rounded-[12px] border px-3 py-2.5 text-center text-sm transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
                                :class="[
                                    allerRetourDisponible ? 'cursor-pointer' : 'cursor-not-allowed opacity-50',
                                    typeBillet === 'aller_retour' ? 'border-primary bg-primary/5 font-medium' : 'text-muted-foreground',
                                ]"
                            >
                                <input v-model="typeBillet" type="radio" value="aller_retour" :disabled="!allerRetourDisponible" class="sr-only" />
                                Aller-retour
                                <span v-if="grilleActive && allerRetourDisponible" class="font-semibold text-foreground">
                                    {{ formatMontant(grilleActive.aller_retour ?? 0) }} FCFA
                                </span>
                                <span v-else-if="tarifActuel" class="text-xs">Non défini</span>
                            </label>
                        </div>
                    </div>
                </section>

                <section class="shrink-0 rounded-[14px] border carte-douce">
                    <p class="flex items-center gap-2 rounded-t-[13px] border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
                        <Wallet class="size-4" /> Mode de paiement
                    </p>
                    <div role="radiogroup" aria-label="Mode de paiement" class="grid grid-cols-2 gap-3 p-4">
                        <label
                            v-for="mode in MODES_PAIEMENT"
                            :key="mode.code"
                            class="relative flex cursor-pointer items-center justify-center gap-2 rounded-[12px] border px-3 py-2.5 text-sm transition-colors has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
                            :class="modePaiement === mode.code ? 'border-primary bg-primary/5 font-medium' : 'text-muted-foreground hover:bg-muted/40'"
                        >
                            <input v-model="modePaiement" type="radio" name="mode-paiement" :value="mode.code" class="sr-only" />
                            <component :is="mode.icone" class="size-4 shrink-0" :class="mode.teinte" />
                            {{ mode.libelle }}
                        </label>
                    </div>
                </section>
            </div>

            <!-- Colonne droite : type de ticket + places (défilement indépendant) -->
            <div class="flex min-h-0 min-w-0 flex-col gap-4 overflow-y-auto pr-1">
                <section class="shrink-0 rounded-[14px] border carte-douce">
                    <p class="flex items-center gap-2 rounded-t-[13px] border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
                        <Banknote class="size-4" /> Type de ticket
                    </p>
                    <div class="flex flex-col gap-3 p-4">
                        <div class="flex items-center justify-between">
                            <span class="text-sm text-muted-foreground">Prix</span>
                            <span class="text-lg font-semibold">{{ formatMontant(prixAffiche) }} FCFA</span>
                        </div>
                        <div class="flex items-center justify-between gap-3">
                            <Label for="timbre" class="text-sm text-muted-foreground">Timbre</Label>
                            <Input
                                id="timbre"
                                v-model.number="timbre"
                                type="number"
                                min="0"
                                step="50"
                                placeholder="0"
                                class="h-8 w-28 text-right"
                            />
                        </div>
                        <div class="flex items-center justify-between border-t pt-3">
                            <span class="text-sm font-medium">Total à payer</span>
                            <span class="text-2xl font-bold">{{ formatMontant(totalAPayer) }} FCFA</span>
                        </div>
                        <div class="flex items-center justify-between gap-3 border-t pt-3">
                            <div>
                                <Label for="commission" class="text-sm text-muted-foreground">Commission courtier</Label>
                                <p class="text-xs text-muted-foreground">Si un courtier a envoyé ce client (facultatif, n'affecte pas le total ci-dessus)</p>
                            </div>
                            <Input
                                id="commission"
                                v-model.number="commission"
                                type="number"
                                min="0"
                                step="50"
                                placeholder="0"
                                class="h-8 w-28 shrink-0 text-right"
                            />
                        </div>
                    </div>
                </section>

                <section class="shrink-0 rounded-[14px] border carte-douce">
                    <p class="flex items-center gap-2 rounded-t-[13px] border-b bg-muted/50 px-3 py-2 text-sm font-semibold">
                        <Armchair class="size-4" /> Places
                        <Badge v-if="placeSelectionnee" variant="default" class="ml-auto">
                            N° {{ placeSelectionnee }} attribuée
                        </Badge>
                    </p>
                    <div class="p-4">
                        <p v-if="!voyageSelectionne" class="text-sm text-muted-foreground">
                            Sélectionnez un voyage pour voir le plan du bus.
                        </p>
                        <SeatMap
                            v-else
                            :nombre-places="voyageSelectionne.nombre_places"
                            :disposition="voyageSelectionne.disposition_sieges"
                            :places-occupees="voyageSelectionne.places_occupees"
                            :place-selectionnee="placeSelectionnee"
                            @select="(place) => (placeSelectionnee = place)"
                        />
                    </div>
                </section>
            </div>
        </div>

        <PaiementMobile
            v-if="session.userId"
            ref="suiviPaiements"
            :user-id="session.userId"
            :impression-en-cours="enVente"
            @imprimer="imprimerBilletPaye"
            @libere="placesLiberees"
        />

        <!-- Barre d'actions : ne fait pas partie du flux scrollable. -->
        <div class="shrink-0 flex flex-wrap items-center justify-end gap-2 border-t bg-background px-6 py-3">
            <span v-if="voyageSelectionne" class="mr-auto text-sm text-muted-foreground">
                Total à encaisser :
                <span class="text-lg font-bold text-foreground">{{ formatMontant(totalAPayer) }} FCFA</span>
            </span>
            <Button variant="outline" @click="annuler">
                <X />
                Fermer
            </Button>
            <Button
                v-if="venteEffectuee"
                variant="secondary"
                @click="nouveauTicket"
            >
                <RotateCcw />
                Nouveau ticket
            </Button>
            <Button :disabled="!peutVendre" @click="demanderConfirmation">
                <Ticket />
                {{ venteEffectuee ? 'Vendre à nouveau' : 'Vendre' }}
            </Button>
        </div>
    </div>

    <!-- Confirmation avant d'enregistrer la vente : évite les erreurs de clic. -->
    <Dialog v-model:open="confirmationOuverte">
        <DialogContent class="sm:max-w-md">
            <DialogHeader>
                <DialogTitle>Confirmer la vente ?</DialogTitle>
                <DialogDescription>
                    Vérifiez les informations avant {{ modePaiement === 'mobile_money' ? 'de lancer le paiement' : "d'imprimer le ticket" }}.
                </DialogDescription>
            </DialogHeader>

            <div v-if="voyageSelectionne && trajetActuel" class="space-y-1.5 rounded-[14px] border carte-douce bg-muted/30 p-3 text-sm">
                <div class="flex justify-between">
                    <span class="text-muted-foreground">Trajet</span>
                    <span class="font-medium">{{ trajetActuel.nom }}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-muted-foreground">Départ</span>
                    <span class="font-medium">
                        {{ formatDateAffichee(voyageSelectionne.date_depart) }} à {{ voyageSelectionne.heure_depart }}
                    </span>
                </div>
                <div class="flex justify-between">
                    <span class="text-muted-foreground">Place</span>
                    <span class="font-medium">N° {{ placeSelectionnee }}</span>
                </div>
                <div class="flex justify-between">
                    <span class="text-muted-foreground">Billet</span>
                    <span class="font-medium">
                        {{ typeBillet === 'aller' ? 'Aller simple' : 'Aller-retour' }}
                        · {{ tarification === 'vip' ? 'VIP' : 'Ordinaire' }}
                    </span>
                </div>
                <div v-if="client.nom || client.telephone" class="flex justify-between">
                    <span class="text-muted-foreground">Client</span>
                    <span class="font-medium">{{ [client.nom, client.prenoms].filter(Boolean).join(' ') || client.telephone }}</span>
                </div>
                <div v-if="commissionValeur > 0" class="flex justify-between">
                    <span class="text-muted-foreground">Commission courtier</span>
                    <span class="font-medium">{{ formatMontant(commissionValeur) }} FCFA</span>
                </div>
                <div class="flex justify-between border-t pt-1.5">
                    <span class="font-medium">Total à encaisser</span>
                    <span class="text-lg font-bold">{{ formatMontant(totalAPayer) }} FCFA</span>
                </div>
            </div>

            <div v-if="modePaiement === 'mobile_money'" class="grid gap-1.5">
                <Label for="telephone_paiement">Numéro mobile money du client</Label>
                <Input id="telephone_paiement" v-model="telephonePaiement" type="tel" inputmode="tel" maxlength="20" placeholder="Ex : 0700000000" />
                <p class="text-xs text-muted-foreground">Le client paie sur son téléphone ; le billet s'imprime une fois payé.</p>
            </div>

            <DialogFooter class="gap-2">
                <Button variant="outline" @click="confirmationOuverte = false">
                    <X />
                    Fermer
                </Button>
                <Button :disabled="enVente || (modePaiement === 'mobile_money' && numeroPaiement.length !== 10)" @click="vendre">
                    <Spinner v-if="enVente" />
                    <Check v-else />
                    {{ enVente ? 'Vente en cours…' : modePaiement === 'mobile_money' ? 'Lancer le paiement' : 'Confirmer' }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>

    <!-- Zone d'impression : invisible à l'écran, seule visible à l'impression. -->
    <div class="zone-impression hidden print:block">
        <TicketRecu v-for="(r, index) in recus" :key="index" :recu="r" :partie="partieImpression" />
    </div>
</template>

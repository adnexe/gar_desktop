import { net } from 'electron';
import { paiementBilletAdmin } from '../apiClient';
import { messageErreurNumerotation } from '../controllers/NumeroOperationError';
import { getDb } from '../database/connection';
import { logger } from '../logger';
import { ConfigRepository } from '../repositories/ConfigRepository';
import { CLE_SYNCHRO_ACTIVE, synchroActive } from '../sync/fileAttente';
import { syncEngine } from '../sync/SyncEngine';
import { BagageService, type DemandeBagage } from './BagageService';
import { CourrierInternationalService, type DemandeCourrierInternational } from './CourrierInternationalService';
import { CourrierService, type DemandeCourrier } from './CourrierService';
import { VenteService, type DemandeVente } from './VenteService';

export type EtatPaiement = {
    ticket_uuid: string; etat: 'en_attente' | 'paye' | 'annule' | 'expire';
    montant: number; telephone: string; expire_at: string; page: string;
};

export type ModulePaiement = 'ticket' | 'bagage' | 'courrier' | 'courrier_international';
export type DemandeAPayer = DemandeVente | DemandeBagage | DemandeCourrier | DemandeCourrierInternational;

const ventes = new VenteService();
const bagages = new BagageService();
const courriers = new CourrierService();
const internationaux = new CourrierInternationalService();

const nom = (alias: string) => `NULLIF(TRIM(COALESCE(${alias}.prenoms, '') || ' ' || COALESCE(${alias}.nom, '')), '')`;

/**
 * Où chaque module range sa vente, et ce qu'admin doit en savoir pour la faire
 * payer (`fiche` : une requête sur son uuid).
 */
const MODULES = {
    ticket: {
        table: 'tickets', numero: 'numero_ticket', place: 'numero_place', montant: '(montant + timbre)', statut: 'statut_ticket',
        service: ventes,
        fiche: '',
    },
    bagage: {
        table: 'bagages', numero: 'numero_bagage', place: 'NULL', montant: 'montant', statut: 'statut_paiement',
        service: bagages,
        fiche: `SELECT u.uuid AS caissier, b.numero_bagage AS numero, b.montant, ${nom('c')} AS client, v.nom AS destination
            FROM bagages b JOIN users u ON u.id = b.user_id LEFT JOIN clients c ON c.id = b.client_id
            LEFT JOIN villes v ON v.id = b.ville_arrivee_id WHERE b.uuid = ?`,
    },
    courrier: {
        table: 'courriers', numero: 'numero_courrier', place: 'NULL', montant: 'montant_total', statut: 'statut',
        service: courriers,
        fiche: `SELECT u.uuid AS caissier, x.numero_courrier AS numero, x.montant_total AS montant, ${nom('c')} AS client, v.nom AS destination
            FROM courriers x JOIN users u ON u.id = x.user_id LEFT JOIN clients c ON c.id = x.expediteur_id
            LEFT JOIN villes v ON v.id = x.ville_arrivee_id WHERE x.uuid = ?`,
    },
    courrier_international: {
        table: 'courriers_internationaux', numero: 'numero_courrier', place: 'NULL', montant: 'montant_total', statut: 'statut',
        service: internationaux,
        fiche: `SELECT u.uuid AS caissier, x.numero_courrier AS numero, x.montant_total AS montant, ${nom('c')} AS client,
                x.ville_destination || ', ' || x.pays_destination AS destination
            FROM courriers_internationaux x JOIN users u ON u.id = x.user_id LEFT JOIN clients c ON c.id = x.expediteur_id
            WHERE x.uuid = ?`,
    },
} as const;

/** Le module vient de l'écran : seuls ceux de la liste touchent la base. */
function definition(module: ModulePaiement) {
    if (!Object.hasOwn(MODULES, module)) throw new Error('Module de paiement inconnu.');

    return MODULES[module];
}

function jeton(): string {
    const token = new ConfigRepository().obtenir('api_token');
    if (!token) throw new Error('Actualisez la connexion avec admin depuis les paramètres.');
    if (!net.isOnline()) throw new Error('Connectez la caisse à Internet, ou encaissez en espèces.');
    // Une vente d'essai ne doit jamais demander de l'argent réel.
    if (!synchroActive(new ConfigRepository().obtenir(CLE_SYNCHRO_ACTIVE))) {
        throw new Error('La synchronisation est désactivée sur ce poste : le mobile money est indisponible.');
    }

    return token;
}

/** Enregistre la vente en attente sur ce poste : rien ne part vers admin avant qu'elle soit validée. */
function enregistrer(module: ModulePaiement, demande: DemandeAPayer, telephone: string) {
    const paiement = { modePaiement: 'mobile_money' as const, telephonePaiement: telephone };

    switch (module) {
        case 'bagage': return bagages.enregistrer({ ...(demande as DemandeBagage), ...paiement });
        case 'courrier': return courriers.enregistrer({ ...(demande as DemandeCourrier), ...paiement });
        case 'courrier_international': return internationaux.enregistrer({ ...(demande as DemandeCourrierInternational), ...paiement });
        default: return ventes.vendre({ ...(demande as DemandeVente), ...paiement });
    }
}

/** Ce qu'admin reçoit pour faire payer : le montant et de quoi reconnaître la vente. */
function aPayer(module: ModulePaiement, demande: DemandeAPayer, vente: { uuid: string }) {
    if (module === 'ticket') {
        const recu = vente as ReturnType<typeof ventes.vendre>;
        const ligne = getDb().prepare(`SELECT v.uuid AS voyage, u.uuid AS caissier FROM tickets t
            JOIN voyages v ON v.id = t.voyage_id JOIN users u ON u.id = t.user_id WHERE t.uuid = ?`)
            .get(recu.uuid) as { voyage: string; caissier: string };

        return {
            user_uuid: ligne.caissier,
            numero_ticket: recu.numero,
            voyage_uuid: ligne.voyage,
            numero_place: recu.numero_place,
            montant: Math.round(recu.total),
            client: (demande as DemandeVente).client.prenoms || null,
            trajet: `${recu.ville_depart} - ${recu.ville_arrivee}`,
        };
    }

    const ligne = getDb().prepare(definition(module).fiche).get(vente.uuid) as
        { caissier: string; numero: string; montant: number; client: string | null; destination: string | null };

    return {
        user_uuid: ligne.caissier,
        numero_ticket: ligne.numero,
        montant: Math.round(ligne.montant),
        client: ligne.client?.slice(0, 100) ?? null,
        trajet: (ligne.destination ?? 'Destination non précisée').slice(0, 150),
    };
}

export const paiementBilletService = {
    /** Prépare la vente sur ce poste et chez admin ; elle s'imprimera une fois payée. */
    async lancer(demande: DemandeAPayer, telephone: string, module: ModulePaiement = 'ticket') {
        definition(module);
        const token = jeton();
        // Le voyage doit être chez admin avant d'y réserver une place.
        if (module === 'ticket') {
            await Promise.race([
                syncEngine.runCycle().catch((erreur) => logger.warn('Envoi avant paiement impossible', erreur)),
                new Promise((fin) => setTimeout(fin, 8000)),
            ]);
        }
        const recu = enregistrer(module, demande, telephone);

        try {
            const paiement = await paiementBilletAdmin<EtatPaiement>(token, '', {
                ...aPayer(module, demande, recu),
                module,
                ticket_uuid: recu.uuid,
                telephone,
            });

            return { recu, paiement };
        } catch (erreur) {
            // Admin a pu réserver avant de perdre la réponse : on libère des deux côtés.
            await paiementBilletAdmin(token, 'annuler', { ticket_uuid: recu.uuid }).catch(() => undefined);
            definition(module).service.annulerImpression(recu.uuid, 'Paiement mobile money non lancé');
            throw erreur;
        }
    },

    statut: (uuid: string) => paiementBilletAdmin<EtatPaiement>(jeton(), 'statut', { ticket_uuid: uuid }),

    /** Admin refuse si le client a déjà payé : la vente reste alors à imprimer. */
    async annuler(uuid: string, module: ModulePaiement = 'ticket') {
        const { service } = definition(module);
        try {
            await paiementBilletAdmin(jeton(), 'annuler', { ticket_uuid: uuid });
        } catch (erreur) {
            // Jamais arrivé chez admin : il n'y a rien à rembourser.
            if (!(erreur instanceof Error) || erreur.message !== 'INCONNU') throw erreur;
        }
        service.annulerImpression(uuid, 'Paiement mobile money annulé');
    },

    /** Les ventes de ce caissier qui attendent leur paiement ou leur impression. */
    enAttente(userId: number, module: ModulePaiement = 'ticket') {
        const { table, numero, place, montant, statut } = definition(module);

        return getDb().prepare(`SELECT uuid, ${numero} AS numero, ${place} AS numero_place,
                ${montant} AS total, paiement_telephone AS telephone
            FROM ${table} WHERE user_id = ? AND mode_paiement = 'mobile_money' AND ${statut} = 'impression_en_attente'
            ORDER BY id`).all(userId) as { uuid: string; numero: string; numero_place: number | null; total: number; telephone: string }[];
    },

    recu: (uuid: string) => ventes.recuDe(uuid),

    /** Payée en ligne et validée : admin doit la recevoir tout de suite, le solde mobile money en dépend. */
    envoyerSiPayeEnLigne(module: ModulePaiement, uuid: string): void {
        const paye = getDb().prepare(`SELECT 1 FROM ${definition(module).table} WHERE uuid = ? AND mode_paiement = 'mobile_money'`).get(uuid);
        if (paye) {
            syncEngine.runCycle().catch((erreur) => logger.warn('Envoi de la vente mobile money reporté', erreur));
        }
    },
};

/** Ce que l'écran appelle : toujours une réponse, jamais une exception brute. */
export async function repondre<T>(action: () => T | Promise<T>) {
    try {
        return { ok: true as const, donnees: await action() };
    } catch (erreur) {
        const message = erreur instanceof Error ? erreur.message : '';
        const connus: Record<string, string> = {
            PLACE_DEJA_VENDUE: 'Cette place vient d\'être vendue, choisissez-en une autre.',
            TARIF_NON_CONFIGURE: 'Ce tarif n\'est pas configuré pour cette agence.',
            COMPTE_NON_AUTORISE_TICKET: 'Ce compte n\'est pas autorisé à vendre des tickets.',
            INCONNU: 'Admin ne connaît pas ce paiement : annulez-le et recommencez.',
            TICKET_INTROUVABLE: 'Aucun ticket ne correspond à ce code.',
            COMPTE_NON_AUTORISE_BAGAGE: 'Ce compte n\'est pas autorisé à enregistrer des bagages.',
            COMPTE_NON_AUTORISE_COURRIER: 'Ce compte n\'est pas autorisé à enregistrer des courriers.',
            COMPTE_NON_AUTORISE_COURRIER_INTERNATIONAL: 'Ce compte n\'est pas autorisé à enregistrer des courriers internationaux.',
            EXPEDITEUR_DESTINATAIRE_REQUIS: 'Expéditeur et destinataire sont obligatoires.',
            DESTINATION_REQUISE: 'Pays et ville de destination sont obligatoires.',
            COLIS_REQUIS: 'Ajoutez au moins un colis.',
        };

        return { ok: false as const, erreur: messageErreurNumerotation(erreur) ?? connus[message] ?? (message || 'Le paiement n\'a pas pu aboutir.') };
    }
}

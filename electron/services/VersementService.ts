import { net, shell } from 'electron';
import { versementAdmin } from '../apiClient';
import { dateCaisseDuJour } from '../database/dates';
import { logger } from '../logger';
import { AgenceRepository } from '../repositories/AgenceRepository';
import { ConfigRepository } from '../repositories/ConfigRepository';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { UserRepository } from '../repositories/UserRepository';
import { VenteCaisseRepository } from '../repositories/VenteCaisseRepository';
import { CLE_SYNCHRO_ACTIVE, synchroActive } from '../sync/fileAttente';
import { syncEngine } from '../sync/SyncEngine';

export type Resultat<T> = { ok: true; donnees: T } | { ok: false; message: string };
export type DemandeVersement = {
    dateVente: string; montant: number; moyen: string; voyageUuid?: string | null;
    /** Ce que le montant paie, module par module. */
    montants?: Record<string, number>;
};
const MODULES = ['ticket', 'bagage', 'courrier', 'courrier_international'] as const;
type Comptes = { vendu: number; verse: number; reste: number };
type ParModule = Partial<Record<string, number>>;
type JourneeServeur = Comptes & {
    date: string;
    ventes?: ParModule;
    verses?: ParModule;
    modules?: ParModule;
    voyages?: Record<string, Comptes & { uuid: string | null }> | unknown[];
    versements?: { voyage_uuid?: string | null }[];
};

/**
 * Ce qui reste à verser, et ce qu'admin accepte d'encaisser maintenant. Une
 * vente qu'admin n'a pas (envoi en attente ou refusé) reste due mais ne se paie
 * pas encore : `payable < reste`. Ce qu'admin a vendu en plus (autre poste) ne
 * doit jamais faire disparaître les ventes de celui-ci.
 */
function aVerser(vendu: number, absent: number, admin: Comptes | undefined) {
    const verse = admin?.verse ?? 0;
    const payable = Math.max(0, Math.min(vendu - absent, admin?.reste ?? 0));
    // Admin compte moins que ce que le poste croit avoir envoyé : c'est dû aussi.
    const manque = (admin?.vendu ?? 0) < vendu - absent ? vendu - verse : 0;

    return { vendu, verse, reste: Math.max(payable + absent, manque), payable };
}

// L'identité vient de la session ouverte sur ce poste, jamais de l'écran.
function contexte(userId: number | null) {
    const users = new UserRepository();
    if (!userId || !users.sessionValide(userId).ok) throw new Error('Reconnectez-vous pour faire un versement.');
    const profil = users.profil(userId);
    const token = new ConfigRepository().obtenir('api_token');
    const agence = new AgenceRepository().actuelle();
    if (!profil || !agence || !token) throw new Error('Actualisez la connexion avec admin depuis les paramètres.');
    if (!net.isOnline()) throw new Error('Connectez cet ordinateur à Internet pour faire un versement.');
    // Ventes d'essai non envoyées : l'argent versé ne correspondrait à rien.
    if (!synchroActive(new ConfigRepository().obtenir(CLE_SYNCHRO_ACTIVE))) {
        throw new Error('La synchronisation est désactivée sur ce poste : le versement en ligne est indisponible.');
    }
    return { token, uuid: profil.uuid, userId, agenceId: agence.id };
}

async function essayer<T>(action: () => Promise<T>): Promise<Resultat<T>> {
    try {
        return { ok: true, donnees: await action() };
    } catch (erreur) {
        return { ok: false, message: erreur instanceof Error ? erreur.message : 'Le versement n’a pas pu aboutir.' };
    }
}

// Le serveur calcule à partir des ventes reçues : on envoie d'abord celles en attente.
async function envoyerLesVentes() {
    await Promise.race([
        syncEngine.runCycle().catch((erreur) => logger.warn('Envoi avant versement impossible', erreur)),
        new Promise((fin) => setTimeout(fin, 15000)),
    ]);
}

/** La journée d'un caissier : ses ventes sur ce poste, rapprochées d'admin. */
async function journeeDe(token: string, caissier: { uuid: string; userId: number }, agenceId: number, date: string) {
    const situation = await versementAdmin<Record<string, unknown> & { journees?: JourneeServeur[]; indisponible?: string | null }>(
        token, 'situation', { user_uuid: caissier.uuid, du: date, au: date });
    const serveur = situation.journees?.find((j) => j.date === date);
    const local = new VenteCaisseRepository().duJour(caissier.userId, agenceId, date);
    const total = (ventes: Record<string, number>) => Object.values(ventes).reduce((somme, montant) => somme + montant, 0);
    const jour = aVerser(total(local.ventes), total(local.absents), serveur);
    const modules = Object.fromEntries(MODULES.map((m) => {
        const compte = aVerser(local.ventes[m], local.absents[m], serveur && {
            vendu: serveur.ventes?.[m] ?? 0, verse: serveur.verses?.[m] ?? 0, reste: serveur.modules?.[m] ?? 0,
        });
        const reste = Math.min(compte.reste, jour.reste);

        return [m, { ...compte, reste, payable: Math.min(compte.payable, reste) }];
    }));
    const chezAdmin = Object.values(serveur?.voyages ?? {}) as (Comptes & { uuid: string | null })[];
    const voyages = local.voyages.map(({ uuid, libelle, billets, billetsAbsents }) => {
        const compte = aVerser(billets, billetsAbsents, chezAdmin.find((a) => a.uuid === uuid));
        const reste = Math.min(compte.reste, modules.ticket.reste);

        return { uuid, libelle, ...compte, reste, payable: Math.min(compte.payable, reste) };
    });
    const journee = { date, ...jour, ventes: local.ventes, modules, versements: serveur?.versements ?? [] };

    return { situation, journee, voyages, absentes: local.absentes };
}

export const versementService = {
    /** La journée en cours seulement, avec les ventes faites sur ce poste. */
    situation: (userId: number | null) => essayer(async () => {
        const { token, uuid, userId: caissier, agenceId } = contexte(userId);
        await envoyerLesVentes();
        const { situation, journee, voyages, absentes } = await journeeDe(token, { uuid, userId: caissier }, agenceId, dateCaisseDuJour());

        return {
            ...situation,
            voyages,
            absentes,
            journees: journee.vendu > 0 || journee.versements.length ? [journee] : [],
            nonEnvoyees: new SyncQueueRepository().compterEnAttente(),
        };
    }),

    /** Le super administrateur consulte les caissiers du poste : il ne paie rien. */
    consultation: (userId: number | null) => essayer(async () => {
        const { token, userId: demandeur, agenceId } = contexte(userId);
        if (new UserRepository().gestionnaire(demandeur)?.role !== 'super_admin') {
            throw new Error('Cette consultation est réservée au super administrateur.');
        }
        await envoyerLesVentes();
        const date = dateCaisseDuJour();
        const caissiers = [];
        let indisponible: string | null = null;

        for (const compte of new VenteCaisseRepository().caissiersDuJour(agenceId, date)) {
            try {
                const { situation, journee, voyages, absentes } = await journeeDe(token, compte, agenceId, date);
                indisponible ??= situation.indisponible ?? null;
                caissiers.push({ uuid: compte.uuid, nom: compte.nom, journee, voyages, absentes, erreur: null });
            } catch (erreur) {
                // Un compte refusé par admin ne doit pas masquer les autres.
                caissiers.push({ uuid: compte.uuid, nom: compte.nom, journee: null, voyages: [], absentes: null,
                    erreur: erreur instanceof Error ? erreur.message : 'Situation indisponible.' });
            }
        }

        return { date, caissiers, indisponible, nonEnvoyees: new SyncQueueRepository().compterEnAttente() };
    }),

    payer: (userId: number | null, demande: DemandeVersement) => essayer(async () => {
        const { token, uuid } = contexte(userId);

        return versementAdmin(token, '', {
            user_uuid: uuid, date_vente: demande?.dateVente, montant: demande?.montant, moyen: demande?.moyen,
            voyage_uuid: demande?.voyageUuid ?? undefined, montants: demande?.montants,
        });
    }),

    statut: (userId: number | null, transaction: string) => essayer(async () => {
        const { token, uuid } = contexte(userId);

        return versementAdmin(token, 'statut', { user_uuid: uuid, uuid: transaction });
    }),

    abandonner: (userId: number | null, transaction: string) => essayer(async () => {
        const { token, uuid } = contexte(userId);

        return versementAdmin(token, 'abandonner', { user_uuid: uuid, uuid: transaction });
    }),

    /** Seule une page de paiement Jèko en https s'ouvre dans le navigateur. */
    ouvrir: (adresse: string) => essayer(async () => {
        const url = new URL(adresse);
        if (url.protocol !== 'https:' || !/(^|\.)jeko\.africa$/.test(url.hostname)) throw new Error('Adresse de paiement inattendue.');
        await shell.openExternal(url.toString());

        return true;
    }),
};

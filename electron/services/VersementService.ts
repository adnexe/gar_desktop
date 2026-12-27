import { net, shell } from 'electron';
import { versementAdmin } from '../apiClient';
import { logger } from '../logger';
import { AgenceRepository } from '../repositories/AgenceRepository';
import { ConfigRepository } from '../repositories/ConfigRepository';
import { SyncQueueRepository } from '../repositories/SyncQueueRepository';
import { UserRepository } from '../repositories/UserRepository';
import { CLE_SYNCHRO_ACTIVE, synchroActive } from '../sync/fileAttente';
import { syncEngine } from '../sync/SyncEngine';

export type Resultat<T> = { ok: true; donnees: T } | { ok: false; message: string };
export type DemandeVersement = { dateVente: string; montant: number; moyen: string };

// L'identité vient de la session ouverte sur ce poste, jamais de l'écran.
function contexte(userId: number | null) {
    const users = new UserRepository();
    if (!userId || !users.sessionValide(userId).ok) throw new Error('Reconnectez-vous pour faire un versement.');
    const profil = users.profil(userId);
    const token = new ConfigRepository().obtenir('api_token');
    if (!profil || !new AgenceRepository().actuelle() || !token) throw new Error('Actualisez la connexion avec admin depuis les paramètres.');
    if (!net.isOnline()) throw new Error('Connectez cet ordinateur à Internet pour faire un versement.');
    // Ventes d'essai non envoyées : l'argent versé ne correspondrait à rien.
    if (!synchroActive(new ConfigRepository().obtenir(CLE_SYNCHRO_ACTIVE))) {
        throw new Error('La synchronisation est désactivée sur ce poste : le versement en ligne est indisponible.');
    }
    return { token, uuid: profil.uuid };
}

async function essayer<T>(action: () => Promise<T>): Promise<Resultat<T>> {
    try {
        return { ok: true, donnees: await action() };
    } catch (erreur) {
        return { ok: false, message: erreur instanceof Error ? erreur.message : 'Le versement n’a pas pu aboutir.' };
    }
}

export const versementService = {
    situation: (userId: number | null, periode?: { du: string; au: string }) => essayer(async () => {
        const { token, uuid } = contexte(userId);
        // Le serveur calcule à partir des ventes reçues : on envoie d'abord celles en attente.
        await Promise.race([
            syncEngine.runCycle().catch((erreur) => logger.warn('Envoi avant versement impossible', erreur)),
            new Promise((fin) => setTimeout(fin, 15000)),
        ]);
        const situation = await versementAdmin<Record<string, unknown>>(token, 'situation', { user_uuid: uuid, du: periode?.du, au: periode?.au });

        return { ...situation, nonEnvoyees: new SyncQueueRepository().compterEnAttente() };
    }),

    payer: (userId: number | null, demande: DemandeVersement) => essayer(async () => {
        const { token, uuid } = contexte(userId);

        return versementAdmin(token, '', {
            user_uuid: uuid, date_vente: demande?.dateVente, montant: demande?.montant, moyen: demande?.moyen,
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

// Règles pures de la file d'envoi (aucune dépendance : testables seules).

/**
 * Ordre d'envoi : les opérations jamais essayées passent AVANT celles qui ont
 * déjà échoué, puis par ancienneté.
 *
 * Le lot lu à chaque cycle est limité. Avec un simple « ORDER BY id », une
 * opération rejouable qui échoue (ex. ticket dont le voyage manque côté admin)
 * reste en tête de file pour toujours : il suffisait de LIMITE tickets bloqués
 * pour qu'AUCUNE vente plus récente ne parte jamais, sans le moindre message.
 */
export const LIMITE_PAR_CYCLE = 50;

export const SQL_EN_ATTENTE =
    `SELECT * FROM sync_queue WHERE statut = 'en_attente' ORDER BY (tentatives > 0) ASC, id ASC LIMIT ?`;

// Entités qui référencent un voyage et dont l'admin répond « voyage introuvable »
// quand il ne l'a pas. Les ventes en cours de route (ramassage) en sont exclues :
// leur voyage appartient volontairement à une autre agence.
const ENTITES_REPARABLES_PAR_LE_VOYAGE = ['tickets', 'courriers', 'lots_bordereaux'];

/** L'admin dit-il qu'il ne connaît pas le voyage de cette opération ? */
export function voyageManquant(statutHttp: number | undefined, message: string | undefined): boolean {
    const texte = message ?? '';

    return statutHttp === 409 && /voyage/i.test(texte) && /(introuvable|pas encore synchronis)/i.test(texte);
}

/** UUID du voyage à renvoyer avant cette opération, ou null si rien à réparer. */
export function uuidVoyageDe(entite: string, payload: Record<string, unknown>): string | null {
    if (!ENTITES_REPARABLES_PAR_LE_VOYAGE.includes(entite)) return null;

    const uuid = payload.voyage_uuid;

    return typeof uuid === 'string' && uuid.trim() !== '' ? uuid : null;
}

/** Horodatage SQLite ou ISO → ISO UTC, ou null. */
export function enIso(valeur: string | null | undefined): string | null {
    if (!valeur) return null;

    const brut = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(valeur) ? `${valeur.replace(' ', 'T')}Z` : valeur;
    const date = new Date(brut);

    return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Le voyage d'une vente est refusé pour de bon par l'admin : la vente ne peut pas passer. */
export class VoyageRefuse extends Error {}

type OperationEnvoyee = { entite: string; uuid: string; operation: string; payload: Record<string, unknown> };

export type DependancesReparation = {
    envoyer: (operation: OperationEnvoyee) => Promise<void>;
    /** Statut HTTP et message renvoyés par l'admin, ou null si l'erreur n'est pas une réponse HTTP. */
    reponseHttp: (erreur: unknown) => { statut?: number; message?: string } | null;
    /** Décision de la caisse sur une erreur d'envoi (même classement que le moteur). */
    classer: (erreur: unknown) => { statut: string; message: string };
    /** Ligne locale complète du voyage, ou null si la caisse ne l'a pas. */
    voyagePayload: (uuid: string) => Record<string, unknown> | null;
    posteClient: boolean;
};

/**
 * Envoie l'opération ; si l'admin dit ne pas connaître son voyage, renvoie d'abord
 * ce voyage (la caisse en a toujours la ligne complète) puis retente.
 *
 * Un voyage peut manquer à l'admin sans que la caisse n'y soit pour rien : supprimé
 * côté admin pendant une vente hors ligne, ou jamais parti. Sans cette réparation,
 * chaque vente de ce voyage restait bloquée à l'infini et manquait aux chiffres.
 */
export async function envoyerAvecReparationVoyage(
    dependances: DependancesReparation,
    entite: string,
    operation: OperationEnvoyee,
    journal: (message: string) => void = () => {},
): Promise<void> {
    try {
        await dependances.envoyer(operation);
    } catch (erreur) {
        const uuidVoyage = uuidVoyageDe(entite, operation.payload);
        const reponse = dependances.reponseHttp(erreur);
        const reparable = uuidVoyage !== null && !dependances.posteClient && reponse !== null && voyageManquant(reponse.statut, reponse.message);
        const payloadVoyage = reparable ? dependances.voyagePayload(uuidVoyage as string) : null;

        if (!payloadVoyage) {
            throw erreur;
        }

        journal(`Voyage ${uuidVoyage} inconnu de l'admin : renvoi avant ${entite} ${operation.uuid}.`);

        try {
            await dependances.envoyer({ entite: 'voyages', uuid: uuidVoyage as string, operation: 'create', payload: payloadVoyage });
        } catch (erreurVoyage) {
            const decision = dependances.classer(erreurVoyage);
            if (decision.statut === 'definitive') {
                throw new VoyageRefuse(`Voyage refusé par l'admin : ${decision.message}`);
            }

            // Panne passagère : on garde l'erreur d'origine, réessai au prochain cycle.
            throw erreur;
        }

        await dependances.envoyer(operation);
    }
}

/** Clé de configuration de l'interrupteur « Synchronisation » (Paramètres). */
export const CLE_SYNCHRO_ACTIVE = 'synchro_active';
export const CLE_SYNCHRO_COUPEE_DEPUIS = 'synchro_coupee_depuis';

/**
 * La synchronisation est ACTIVE sauf si quelqu'un l'a coupée explicitement ('0').
 *
 * Le défaut doit être « active » : une caisse neuve, une base ancienne, une
 * configuration effacée ou une valeur illisible ne doivent jamais couper les
 * ventes réelles sans que personne ne l'ait voulu.
 */
export function synchroActive(valeur: string | null | undefined): boolean {
    return valeur !== '0';
}

// --- Alerte « envois en retard » (poste mal connecté) --------------------------------------------
export const CLE_DERNIER_ENVOI_REUSSI = 'synchro_dernier_envoi_reussi';
export const RETARD_MINUTES = 120;

/**
 * Faut-il alerter la caisse que ses ventes ne partent plus ?
 *
 * Dès UNE seule opération : elle attend depuis 2 h ET aucun envoi n'a réussi depuis 2 h.
 * Les durées viennent des dates enregistrées : le temps où l'application était fermée
 * compte, l'alerte est donc due dès l'ouverture.
 */
export function envoisEnRetard(params: {
    active: boolean;
    enAttente: number;
    plusAncienAt: string | null;
    dernierEnvoiAt: string | null;
    maintenant?: Date;
}): boolean {
    // Coupée volontairement : le bandeau « Mode test » le dit déjà.
    if (!params.active || params.enAttente <= 0 || !params.plusAncienAt) return false;

    const maintenant = (params.maintenant ?? new Date()).getTime();
    const minutesDepuis = (iso: string | null): number => {
        const date = iso ? Date.parse(iso) : Number.NaN;

        return Number.isNaN(date) ? Number.POSITIVE_INFINITY : (maintenant - date) / 60_000;
    };

    return Math.min(minutesDepuis(params.plusAncienAt), minutesDepuis(params.dernierEnvoiAt)) >= RETARD_MINUTES;
}

/**
 * Envoie lot après lot tant que la file diminue. S'arrête dès qu'un lot ne fait
 * rien partir (pas d'Internet, serveur en panne) : on réessaiera plus tard.
 */
export async function viderEnBoucle(deps: {
    compterEnAttente: () => number;
    envoyerUnLot: () => Promise<void>;
    continuer: () => boolean;
}): Promise<void> {
    let restant = deps.compterEnAttente();

    while (restant > 0 && deps.continuer()) {
        await deps.envoyerUnLot();
        const apres = deps.compterEnAttente();
        if (apres >= restant) return;
        restant = apres;
    }
}

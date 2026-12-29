import { getDb } from '../database/connection';

export type VentesCaisse = { ticket: number; bagage: number; courrier: number; courrier_international: number };
/** Le voyage ne concerne que les billets. */
export type VentesVoyage = { uuid: string; libelle: string; billets: number; billetsAbsents: number };
/** Ventes du poste qu'admin n'a pas : envoi encore en attente, ou refusé. */
export type VentesAbsentes = { nombre: number; montant: number; motif: string | null };

type Ligne = { uuid: string | null; total: number; absent: number; nombre: number; motif: string | null };

// Une vente dont l'envoi n'a pas abouti : admin ne la connaît pas.
const jointureEnvoi = (table: string) => `LEFT JOIN sync_queue q ON q.entite = '${table}' AND q.entite_uuid = x.uuid
    AND q.operation = 'create' AND q.statut <> 'synchronise'`;
const colonnes = (somme: string) => `COALESCE(SUM(${somme}), 0) AS total,
    COALESCE(SUM(CASE WHEN q.id IS NOT NULL THEN ${somme} ELSE 0 END), 0) AS absent,
    COUNT(q.id) AS nombre, MAX(q.derniere_erreur) AS motif`;
const aucune = (): VentesCaisse => ({ ticket: 0, bagage: 0, courrier: 0, courrier_international: 0 });

/**
 * Ce que le caissier connecté a vendu sur CE poste dans la journée, au total et
 * voyage par voyage : c'est ce que l'écran « Versement » affiche. Comme à la fin
 * de caisse, tous les départs du jour sont proposés, même sans vente. Les règles
 * sont celles d'admin (VersementEnLigne) : les changer là-bas impose de les
 * changer ici.
 */
export class VenteCaisseRepository {
    /** Les comptes qui ont vendu à cette gare, sur ce poste, dans la journée. */
    caissiersDuJour(agenceId: number, date: string): { userId: number; uuid: string; nom: string }[] {
        return getDb().prepare(`SELECT MIN(u.id) AS userId, u.uuid, u.name AS nom FROM users u
            WHERE COALESCE(u.supprime_localement, 0) = 0 AND u.agent_id IN (
                SELECT t.agent_id FROM tickets t JOIN voyages v ON v.id = t.voyage_id WHERE v.agence_depart_id = ? AND date(t.created_at) = date(?)
                UNION SELECT agent_id FROM bagages WHERE agence_id = ? AND date(created_at) = date(?)
                UNION SELECT agent_id FROM courriers WHERE agence_depart_id = ? AND date(created_at) = date(?)
                UNION SELECT agent_id FROM courriers_internationaux WHERE agence_depart_id = ? AND date(created_at) = date(?))
            GROUP BY u.agent_id ORDER BY u.name`)
            .all(agenceId, date, agenceId, date, agenceId, date, agenceId, date) as { userId: number; uuid: string; nom: string }[];
    }

    duJour(userId: number, agenceId: number, date: string): {
        ventes: VentesCaisse; absents: VentesCaisse; absentes: VentesAbsentes; voyages: VentesVoyage[];
    } {
        const db = getDb();
        const agent = (db.prepare('SELECT agent_id FROM users WHERE id = ?').get(userId) as { agent_id: number | null } | undefined)?.agent_id;
        const ventes = aucune();
        const absents = aucune();
        const absentes: VentesAbsentes = { nombre: 0, montant: 0, motif: null };
        const noter = (module: keyof VentesCaisse, ligne: Ligne) => {
            ventes[module] += ligne.total;
            absents[module] += ligne.absent;
            absentes.nombre += ligne.nombre;
            absentes.montant += ligne.absent;
            absentes.motif ??= ligne.motif;
        };
        const voyages = new Map<string, VentesVoyage & { ordre: string }>();
        const champs = `SELECT v.uuid, i.nom, date(v.date_depart) AS jour, substr(v.heure_depart, 1, 5) AS heure, v.numero_depart AS numero
            FROM voyages v LEFT JOIN itineraires i ON i.id = v.itineraire_id`;
        const infos = db.prepare(`${champs} WHERE v.uuid = ?`);
        type Depart = { uuid: string; nom: string | null; jour: string; heure: string | null; numero: number };

        const retenir = (v: Depart) => {
            let voyage = voyages.get(v.uuid);
            if (!voyage) {
                // Un billet vendu aujourd'hui peut partir un autre jour : on le précise.
                const autreJour = v.jour === date ? null : `départ le ${v.jour.slice(8, 10)}/${v.jour.slice(5, 7)}`;
                voyage = {
                    uuid: v.uuid,
                    libelle: [v.nom ?? 'Voyage', v.heure, `départ ${v.numero}`, autreJour].filter(Boolean).join(' · '),
                    billets: 0,
                    billetsAbsents: 0,
                    ordre: `${v.jour}-${v.heure ?? ''}-${String(v.numero).padStart(3, '0')}`,
                };
                voyages.set(v.uuid, voyage);
            }

            return voyage;
        };

        for (const v of db.prepare(`${champs} WHERE v.agence_depart_id = ? AND date(v.date_depart) = date(?)`).all(agenceId, date) as Depart[]) {
            retenir(v);
        }

        const ajouter = (module: keyof VentesCaisse, table: string, somme: string, filtre: string) => {
            const lignes = db.prepare(`SELECT v.uuid AS uuid, ${colonnes(somme)}
                FROM ${table} x LEFT JOIN voyages v ON v.id = x.voyage_id ${jointureEnvoi(table)}
                WHERE x.agent_id = ? AND ${filtre} AND date(x.created_at) = date(?)
                GROUP BY v.uuid`).all(agent ?? null, agenceId, date) as Ligne[];

            for (const ligne of lignes) {
                noter(module, ligne);
                // Seuls les billets se versent voyage par voyage.
                if (!ligne.uuid || module !== 'ticket') continue;
                const voyage = retenir(infos.get(ligne.uuid) as Depart);
                voyage.billets += ligne.total;
                voyage.billetsAbsents += ligne.absent;
            }
        };

        ajouter('ticket', 'tickets', 'x.montant + x.timbre',
            "v.agence_depart_id = ? AND x.statut_ticket = 'valide' AND x.statut_paiement = 'paye'");
        ajouter('bagage', 'bagages', 'x.montant', "x.agence_id = ? AND x.statut_paiement = 'paye'");
        ajouter('courrier', 'courriers', 'x.montant_total', "x.agence_depart_id = ? AND x.statut = 'enregistre'");

        // Le courrier international n'a pas de voyage.
        noter('courrier_international', db.prepare(`SELECT ${colonnes('x.montant_total')}
            FROM courriers_internationaux x ${jointureEnvoi('courriers_internationaux')}
            WHERE x.agent_id = ? AND x.agence_depart_id = ? AND date(x.created_at) = date(?) AND x.statut <> 'annule'`)
            .get(agent ?? null, agenceId, date) as Ligne);

        return {
            ventes,
            absents,
            absentes,
            voyages: [...voyages.values()].sort((a, b) => a.ordre.localeCompare(b.ordre)).map(({ ordre: _ordre, ...v }) => v),
        };
    }
}

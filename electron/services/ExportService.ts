import { getDb } from '../database/connection';

export type ModuleExport = 'tickets' | 'bagages' | 'courriers' | 'courriers_internationaux';

export type DemandeExport = {
    module: ModuleExport;
    agenceId: number;
    date?: string;
    userId?: number | null;
};

type Ligne = Record<string, unknown>;
type Tableau = { titre: string; lignes: Ligne[] };

/**
 * Export tableur des ventes du poste.
 *
 * Deux règles tiennent tout le fichier :
 *
 * 1. Le périmètre est EXACTEMENT celui de l'écran — même agence, même date,
 *    même agent. Un export qui ne retrouve pas le total affiché ne sert à rien :
 *    personne ne saurait lequel des deux croire.
 * 2. Toutes les colonnes de la table partent, `id` et `uuid` compris. C'est ce
 *    qui permet de rapprocher une ligne du fichier avec la même ligne côté
 *    admin, ou de retrouver une opération citée dans un journal de synchro.
 */
const MODULES: Record<ModuleExport, {
    libelle: string;
    fichier: string;
    // Les libellés joints sont préfixés pour ne jamais écraser une colonne de
    // la table : `SELECT t.*` passe en premier, une collision le remplacerait.
    principal: string;
    detail?: { titre: string; sql: string };
}> = {
    tickets: {
        libelle: 'Tickets',
        fichier: 'tickets',
        principal: `
            SELECT t.*,
                   ref_agent.nom AS ref_agent,
                   ref_user.name AS ref_utilisateur,
                   ref_client.nom AS ref_client_nom,
                   ref_client.prenoms AS ref_client_prenoms,
                   ref_client.telephone AS ref_client_telephone,
                   ref_trajet.nom AS ref_trajet,
                   ref_voyage.date_depart AS ref_voyage_date,
                   ref_voyage.heure_depart AS ref_voyage_heure,
                   ref_voyage.uuid AS ref_voyage_uuid
              FROM tickets t
              JOIN voyages ref_voyage ON ref_voyage.id = t.voyage_id
              LEFT JOIN trajets ref_trajet ON ref_trajet.id = t.trajet_id
              LEFT JOIN agents ref_agent ON ref_agent.id = t.agent_id
              LEFT JOIN users ref_user ON ref_user.id = t.user_id
              LEFT JOIN clients ref_client ON ref_client.id = t.client_id
             WHERE ref_voyage.agence_depart_id = ? AND date(t.created_at) = date(?)
               AND t.statut_ticket = 'valide'
               AND (? IS NULL OR t.user_id = ?)
             ORDER BY t.created_at DESC`,
    },
    bagages: {
        libelle: 'Bagages',
        fichier: 'bagages',
        principal: `
            SELECT b.*,
                   ref_agent.nom AS ref_agent,
                   ref_user.name AS ref_utilisateur,
                   ref_client.nom AS ref_client_nom,
                   ref_client.prenoms AS ref_client_prenoms,
                   ref_client.telephone AS ref_client_telephone,
                   ref_ville.nom AS ref_destination,
                   ref_ticket.numero_ticket AS ref_numero_ticket
              FROM bagages b
              LEFT JOIN agents ref_agent ON ref_agent.id = b.agent_id
              LEFT JOIN users ref_user ON ref_user.id = b.user_id
              LEFT JOIN clients ref_client ON ref_client.id = b.client_id
              LEFT JOIN villes ref_ville ON ref_ville.id = b.ville_arrivee_id
              LEFT JOIN tickets ref_ticket ON ref_ticket.id = b.ticket_id
             WHERE b.agence_id = ? AND date(b.created_at) = date(?)
               AND b.statut_paiement = 'paye'
               AND (? IS NULL OR b.user_id = ?)
             ORDER BY b.created_at DESC`,
    },
    courriers: {
        libelle: 'Courrier',
        fichier: 'courrier',
        principal: `
            SELECT c.*,
                   ref_agent.nom AS ref_agent,
                   ref_user.name AS ref_utilisateur,
                   ref_ville.nom AS ref_destination,
                   ref_exp.nom AS ref_expediteur_nom,
                   ref_exp.prenoms AS ref_expediteur_prenoms,
                   ref_exp.telephone AS ref_expediteur_telephone,
                   ref_dest.nom AS ref_destinataire_nom,
                   ref_dest.prenoms AS ref_destinataire_prenoms,
                   ref_dest.telephone AS ref_destinataire_telephone
              FROM courriers c
              LEFT JOIN agents ref_agent ON ref_agent.id = c.agent_id
              LEFT JOIN users ref_user ON ref_user.id = c.user_id
              LEFT JOIN villes ref_ville ON ref_ville.id = c.ville_arrivee_id
              LEFT JOIN clients ref_exp ON ref_exp.id = c.expediteur_id
              LEFT JOIN clients ref_dest ON ref_dest.id = c.destinataire_id
             WHERE c.agence_depart_id = ? AND date(c.created_at) = date(?)
               AND c.statut = 'enregistre'
               AND (? IS NULL OR c.user_id = ?)
             ORDER BY c.created_at DESC`,
        detail: {
            titre: 'Détail des colis',
            sql: `
                SELECT co.*,
                       c.uuid AS ref_courrier_uuid,
                       c.numero_courrier AS ref_numero_courrier
                  FROM colis co
                  JOIN courriers c ON c.id = co.courrier_id
                 WHERE c.agence_depart_id = ? AND date(c.created_at) = date(?)
                   AND c.statut = 'enregistre'
                   AND (? IS NULL OR c.user_id = ?)
                 ORDER BY c.created_at DESC, co.id`,
        },
    },
    courriers_internationaux: {
        libelle: 'Courrier international',
        fichier: 'courrier-international',
        principal: `
            SELECT ci.*,
                   ref_agent.nom AS ref_agent,
                   ref_user.name AS ref_utilisateur,
                   ref_exp.nom AS ref_expediteur_nom,
                   ref_exp.prenoms AS ref_expediteur_prenoms,
                   ref_exp.telephone AS ref_expediteur_telephone,
                   ref_dest.nom AS ref_destinataire_nom,
                   ref_dest.prenoms AS ref_destinataire_prenoms,
                   ref_dest.telephone AS ref_destinataire_telephone
              FROM courriers_internationaux ci
              LEFT JOIN agents ref_agent ON ref_agent.id = ci.agent_id
              LEFT JOIN users ref_user ON ref_user.id = ci.user_id
              LEFT JOIN clients ref_exp ON ref_exp.id = ci.expediteur_id
              LEFT JOIN clients ref_dest ON ref_dest.id = ci.destinataire_id
             WHERE ci.agence_depart_id = ? AND date(ci.created_at) = date(?)
               AND ci.statut != 'annule'
               AND (? IS NULL OR ci.user_id = ?)
             ORDER BY ci.created_at DESC`,
        detail: {
            titre: 'Détail des colis',
            sql: `
                SELECT co.*,
                       ci.uuid AS ref_courrier_uuid,
                       ci.numero_courrier AS ref_numero_courrier
                  FROM colis_internationaux co
                  JOIN courriers_internationaux ci ON ci.id = co.courrier_international_id
                 WHERE ci.agence_depart_id = ? AND date(ci.created_at) = date(?)
                   AND ci.statut != 'annule'
                   AND (? IS NULL OR ci.user_id = ?)
                 ORDER BY ci.created_at DESC, co.id`,
        },
    },
};

function interroger(sql: string, demande: DemandeExport): Ligne[] {
    const userId = demande.userId ?? null;

    return getDb()
        .prepare(sql)
        .all(demande.agenceId, demande.date ?? 'now', userId, userId) as Ligne[];
}

function echapper(valeur: unknown): string {
    if (valeur === null || valeur === undefined) return '';

    return String(valeur)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function tableHtml(tableau: Tableau): string {
    if (tableau.lignes.length === 0) {
        return `<p><b>${echapper(tableau.titre)}</b></p><p>Aucune ligne.</p>`;
    }

    const colonnes = Object.keys(tableau.lignes[0]);
    const entetes = colonnes.map((c) => `<th>${echapper(c)}</th>`).join('');
    const corps = tableau.lignes
        .map((ligne) => `<tr>${colonnes.map((c) => `<td>${echapper(ligne[c])}</td>`).join('')}</tr>`)
        .join('');

    return `<p><b>${echapper(tableau.titre)}</b> — ${tableau.lignes.length} ligne(s)</p>
<table border="1"><thead><tr>${entetes}</tr></thead><tbody>${corps}</tbody></table>`;
}

export function construireExport(demande: DemandeExport): { nomFichier: string; contenu: string; lignes: number } {
    const config = MODULES[demande.module];
    if (!config) {
        throw new Error('Module inconnu pour l’export.');
    }

    const principal = interroger(config.principal, demande);
    const tableaux: Tableau[] = [{ titre: config.libelle, lignes: principal }];

    if (config.detail) {
        tableaux.push({ titre: config.detail.titre, lignes: interroger(config.detail.sql, demande) });
    }

    const jour = (demande.date ?? new Date().toISOString().slice(0, 10)).slice(0, 10);

    // Classeur au format HTML lu par Excel : `mso-number-format:'@'` force le
    // texte sur toutes les cellules. Sans lui, Excel convertit les uuid et
    // rogne le zéro de tête des numéros de téléphone.
    const contenu = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="utf-8" />
<style>td, th { mso-number-format:'\\@'; border: 1px solid #ccc; padding: 2px 4px; }
th { background: #eee; font-weight: bold; }</style></head>
<body>
<p><b>${echapper(config.libelle)}</b> — journée du ${echapper(jour)}${demande.userId ? ' — un seul agent' : ' — tous les agents'}</p>
${tableaux.map(tableHtml).join('\n<p></p>\n')}
</body></html>`;

    return {
        nomFichier: `${config.fichier}-${jour}.xls`,
        contenu,
        lignes: principal.length,
    };
}

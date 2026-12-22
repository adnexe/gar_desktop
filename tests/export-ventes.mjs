// L'export tableur doit tenir deux promesses : le même périmètre que l'écran
// (agence, date, agent) et toutes les colonnes de la base, id et uuid compris.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import ts from 'typescript';
import { migrations } from '../electron/database/migrations/index.ts';

function charger(file, mocks) {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(readFileSync(file, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText, { exports, Buffer, Error, Date, String, Object, JSON, process: { env: {} }, require: (name) => {
        if (!(name in mocks)) throw new Error(`Import inattendu : ${name}`);
        return mocks[name];
    } });
    return exports;
}

const db = new DatabaseSync(':memory:');
for (const m of migrations) db.exec(m.sql);

const HIER = '2026-10-26 09:00:00';
const JOUR = '2026-10-27 09:00:00';

db.exec(`
    INSERT INTO villes (id, uuid, nom) VALUES (1, 'v-1', 'Abidjan'), (2, 'v-2', 'Bouake');
    INSERT INTO agences (id, uuid, nom, reference, ville_id) VALUES (1, 'a-1', 'Gare Adjame', 'AG-1', 1), (2, 'a-2', 'Autre gare', 'AG-2', 2);
    INSERT INTO agents (id, uuid, agence_id, nom, type_agent, actif) VALUES (1, 'ag-1', 1, 'Awa', 'ticket,bagage,courrier', 1), (2, 'ag-2', 1, 'Bintou', 'ticket,bagage,courrier', 1);
    INSERT INTO users (id, uuid, name, number, password, role, agent_id, actif) VALUES (1, 'us-1', 'Awa', '0101010101', 'x', 'agent', 1, 1), (2, 'us-2', 'Bintou', '0202020202', 'x', 'agent', 2, 1);
    INSERT INTO clients (id, uuid, nom, prenoms, telephone, source) VALUES (1, 'cl-1', 'Kone', 'Awa', '0707070707', 'ticket'), (2, 'cl-2', 'Traore', 'Ali', '0808080808', 'courrier');
    INSERT INTO itineraires (id, uuid, ville_depart_id, ville_arrivee_id, nom) VALUES (1, 'it-1', 1, 2, 'Abidjan - Bouake');
    INSERT INTO trajets (id, uuid, ville_depart_id, ville_arrivee_id, nom) VALUES (1, 'tr-1', 1, 2, 'Abidjan - Bouake');
    INSERT INTO vehicules (id, uuid, immatriculation, nombre_places) VALUES (1, 've-1', '1234 AB 01', 30);
    INSERT INTO voyages (id, uuid, agence_depart_id, itineraire_id, vehicule_id, date_depart, heure_depart, numero_depart)
        VALUES (1, 'vo-1', 1, 1, 1, '2026-10-27', '08:00', 1), (2, 'vo-2', 2, 1, 1, '2026-10-27', '09:00', 1);

    -- Du jour, agence 1 : deux agents
    INSERT INTO tickets (id, uuid, voyage_id, agent_id, user_id, client_id, trajet_id, type_billet, numero_place, montant, timbre, statut_paiement, statut_ticket, numero_ticket, created_at)
        VALUES (1, 'ti-1', 1, 1, 1, 1, 1, 'aller_simple', 1, 5000, 0, 'paye', 'valide', 'ADJ001000001', '${JOUR}'),
               (2, 'ti-2', 1, 2, 2, 1, 1, 'aller_simple', 2, 5000, 0, 'paye', 'valide', 'ADJ001000002', '${JOUR}'),
               -- la veille : hors périmètre
               (3, 'ti-3', 1, 1, 1, 1, 1, 'aller_simple', 3, 5000, 0, 'paye', 'valide', 'ADJ001000003', '${HIER}'),
               -- annulé : l'écran ne le montre pas
               (4, 'ti-4', 1, 1, 1, 1, 1, 'aller_simple', 4, 5000, 0, 'paye', 'annule', 'ADJ001000004', '${JOUR}'),
               -- autre agence
               (5, 'ti-5', 2, 1, 1, 1, 1, 'aller_simple', 5, 5000, 0, 'paye', 'valide', 'AUT001000001', '${JOUR}');

    INSERT INTO bagages (id, uuid, numero_bagage, agence_id, ville_arrivee_id, user_id, agent_id, client_id, montant, statut_paiement, created_at)
        VALUES (1, 'ba-1', 'ADJ001000001', 1, 2, 1, 1, 1, 1500, 'paye', '${JOUR}'),
               (2, 'ba-2', 'ADJ001000002', 1, 2, 2, 2, 1, 1500, 'impaye', '${JOUR}');

    INSERT INTO courriers (id, uuid, numero_courrier, agence_depart_id, ville_arrivee_id, expediteur_id, destinataire_id, user_id, agent_id, prix_expedition, montant_colis, montant_total, statut, created_at)
        VALUES (1, 'co-1', 'ADJ001000001', 1, 2, 1, 2, 1, 1, 1000, 5000, 1000, 'enregistre', '${JOUR}');
    INSERT INTO colis (id, uuid, courrier_id, nom, type, quantite, prix, montant, created_at)
        VALUES (1, 'cs-1', 1, 'Carton', 'gros', 2, 2500, 5000, '${JOUR}');

    INSERT INTO courriers_internationaux (id, uuid, numero_courrier, agence_depart_id, expediteur_id, destinataire_id, user_id, agent_id, pays_destination, ville_destination, mode_facturation, frais_expedition, valeur_colis, montant_total, statut, created_at)
        VALUES (1, 'ci-1', 'ADJI001', 1, 1, 2, 1, 1, 'France', 'Paris', 'par_kilo', 3000, 20000, 3000, 'enregistre', '${JOUR}');
    INSERT INTO colis_internationaux (id, uuid, courrier_international_id, nom, type, quantite, poids_kg, prix, montant, frais_unitaire, frais_expedition, created_at)
        VALUES (1, 'csi-1', 1, 'Document', 'petit', 1, 1.5, 20000, 20000, 2000, 3000, '${JOUR}');
`);

const { construireExport } = charger('electron/services/ExportService.ts', {
    '../database/connection': { getDb: () => db },
});

const entetes = (contenu) => [...contenu.matchAll(/<th>([^<]*)<\/th>/g)].map((m) => m[1]);
const lignesTableau = (contenu) => [...contenu.matchAll(/<tbody>(.*?)<\/tbody>/gs)].map((m) => (m[1].match(/<tr>/g) ?? []).length);

// 1. Toutes les colonnes de la base sortent, id et uuid compris.
{
    const { contenu, lignes, nomFichier } = construireExport({ module: 'tickets', agenceId: 1, date: '2026-10-27' });
    const colonnes = entetes(contenu);

    for (const attendue of ['id', 'uuid', 'numero_ticket', 'montant', 'commission', 'created_at', 'recupere_admin_at']) {
        assert.ok(colonnes.includes(attendue), `La colonne ${attendue} doit être exportée.`);
    }
    assert.ok(colonnes.includes('ref_agent'), 'Le nom de l’agent accompagne son identifiant.');
    assert.equal(lignes, 2, 'Seuls les tickets valides du jour et de cette agence.');
    assert.equal(nomFichier, 'tickets-2026-10-27.xls');
    assert.ok(contenu.includes("mso-number-format:'\\@'"), 'Les cellules sont forcées en texte (uuid, zéro de tête).');
}

// 2. Le filtre par agent de l'écran est repris tel quel.
{
    const tous = construireExport({ module: 'tickets', agenceId: 1, date: '2026-10-27' });
    const awa = construireExport({ module: 'tickets', agenceId: 1, date: '2026-10-27', userId: 1 });

    assert.equal(tous.lignes, 2);
    assert.equal(awa.lignes, 1, 'Un écran filtré sur un agent exporte ce seul agent.');
    assert.ok(awa.contenu.includes('un seul agent'));
    assert.ok(tous.contenu.includes('tous les agents'));
}

// 3. Le périmètre est celui de l'écran : ni la veille, ni une autre agence,
//    ni une vente que la liste ne montre pas.
{
    assert.equal(construireExport({ module: 'tickets', agenceId: 1, date: '2026-10-26' }).lignes, 1, 'La veille a sa propre journée.');
    assert.equal(construireExport({ module: 'tickets', agenceId: 2, date: '2026-10-27' }).lignes, 1, 'Chaque agence n’exporte que les siennes.');
    assert.equal(construireExport({ module: 'bagages', agenceId: 1, date: '2026-10-27' }).lignes, 1, 'Un bagage impayé n’est pas une vente.');
}

// 4. Les colis partent avec leur courrier, dans un second tableau rattaché.
{
    const { contenu, lignes } = construireExport({ module: 'courriers', agenceId: 1, date: '2026-10-27' });

    assert.equal(lignes, 1);
    assert.ok(contenu.includes('Détail des colis'));
    assert.deepEqual(lignesTableau(contenu), [1, 1], 'Un courrier, et son colis dans le second tableau.');
    assert.ok(contenu.includes('ref_courrier_uuid'), 'Chaque colis porte l’uuid de son courrier.');
    assert.ok(contenu.includes('cs-1') && contenu.includes('co-1'));
}

{
    const { contenu, lignes } = construireExport({ module: 'courriers_internationaux', agenceId: 1, date: '2026-10-27' });
    assert.equal(lignes, 1);
    assert.ok(contenu.includes('poids_kg'), 'Le détail international porte le poids.');
    assert.deepEqual(lignesTableau(contenu), [1, 1]);
}

// 5. Une journée sans vente ne produit pas un fichier vide trompeur.
{
    assert.equal(construireExport({ module: 'courriers', agenceId: 1, date: '2026-01-01' }).lignes, 0);
}

// 6. Un module inconnu est refusé.
assert.throws(() => construireExport({ module: 'inconnu', agenceId: 1 }), /Module inconnu/);

console.log('export-ventes : 6 scénarios OK');

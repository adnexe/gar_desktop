// Un client, c'est un numero. Ce test verrouille la regle sur les trois
// chemins qui creaient jusqu'ici une fiche par guichet : la recherche au
// comptoir, l'enregistrement d'une vente, et la reprise depuis le serveur.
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
    }).outputText, { exports, Buffer, Error, Date, process: { env: {} }, require: name => {
        if (!(name in mocks)) throw new Error(`Import inattendu : ${name}`);
        return mocks[name];
    } });
    return exports;
}

function baseVierge() {
    const db = new DatabaseSync(':memory:');
    for (const m of migrations) db.exec(m.sql);
    return db;
}

function depot(db) {
    const file = charger('electron/repositories/ClientRepository.ts', {
        '../database/connection': { getDb: () => db },
        '../database/ids': { nouvelUuid: () => 'uuid-' + Math.random().toString(16).slice(2) },
        '../sync/QueueManager': { queueManager: { ajouter: (...a) => envois.push(a) } },
    });
    return new file.ClientRepository();
}

const envois = [];
const nombre = (db, sql, ...args) => db.prepare(sql).get(...args);

// 1. La recherche au comptoir retrouve un client connu du guichet courrier.
{
    const db = baseVierge();
    db.exec(`INSERT INTO clients (uuid, nom, telephone, source) VALUES ('u-courrier', 'Diaby', '0202020202', 'courrier')`);
    const clients = depot(db);

    const trouve = clients.parTelephone('02 02-02 02 02');
    assert.ok(trouve, "Un habitue du courrier doit etre retrouve par son numero.");
    assert.equal(trouve.nom, 'Diaby');
}

// 2. Une vente au guichet ticket reprend la fiche au lieu d'en ouvrir une deuxieme.
{
    const db = baseVierge();
    db.exec(`INSERT INTO clients (uuid, nom, telephone, source) VALUES ('u-courrier', 'Diaby', '0202020202', 'courrier')`);
    const clients = depot(db);

    const client = clients.trouverOuCreer({ nom: 'Diaby', prenoms: 'Moussa', telephone: '0202020202' }, 'ticket');

    assert.equal(nombre(db, 'SELECT COUNT(*) n FROM clients').n, 1, 'Pas de deuxieme fiche pour le meme numero.');
    assert.equal(client.uuid, 'u-courrier', 'La fiche existante est reprise, avec son uuid.');
    assert.equal(nombre(db, 'SELECT source FROM clients WHERE id = ?', client.id).source, 'courrier',
        "La source dit par quel guichet le client est entre : elle ne bascule pas.");
    assert.equal(nombre(db, 'SELECT prenoms FROM clients WHERE id = ?', client.id).prenoms, 'Moussa',
        'Les informations saisies completent la fiche.');
}

// 3. Un numero inconnu ouvre bien une fiche.
{
    const db = baseVierge();
    const clients = depot(db);
    clients.trouverOuCreer({ nom: 'Kone', telephone: '0101010101' }, 'ticket');
    assert.equal(nombre(db, 'SELECT COUNT(*) n FROM clients').n, 1);
}

// 4. Une fiche descendue du serveur ne duplique pas un numero deja connu,
//    et ne reecrit ni l'uuid ni la source de la fiche locale.
{
    const db = baseVierge();
    db.exec(`INSERT INTO clients (uuid, nom, telephone, source) VALUES ('u-local', 'Kone', '0101010101', 'ticket')`);
    const clients = depot(db);

    const id = clients.importerDepuisServeur({
        uuid: 'u-serveur', nom: 'Kone', prenoms: 'Awa', telephone: '0101010101',
        cni: null, source: 'courrier', created_at: null, updated_at: null,
    });

    assert.equal(nombre(db, 'SELECT COUNT(*) n FROM clients').n, 1);
    const fiche = nombre(db, 'SELECT uuid, source, prenoms FROM clients WHERE id = ?', id);
    assert.equal(fiche.uuid, 'u-local', "L'uuid local est conserve.");
    assert.equal(fiche.source, 'ticket', 'La source locale est conservee.');
    assert.equal(fiche.prenoms, 'Awa', 'Les informations du serveur completent la fiche.');
}

// 5. La migration fusionne les fiches deja en double et emporte leurs ventes.
{
    const db = new DatabaseSync(':memory:');
    for (const m of migrations) {
        if (m.nom === '0026_fusionner_les_clients_par_numero') break;
        db.exec(m.sql);
    }
    // Cles etrangeres actives : si la fusion supprimait une fiche encore
    // referencee, l'insertion ci-dessous echouerait.
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(`
        INSERT INTO villes (id, uuid, nom) VALUES (1, 'v-1', 'Bouake');
        INSERT INTO agences (id, uuid, nom, reference, ville_id) VALUES (1, 'a-1', 'Gare Adjame', 'AG-TEST', 1);
        INSERT INTO users (id, uuid, name, number, password, role) VALUES (1, 'us-1', 'Caissier', '0100000000', 'x', 'agent');
        INSERT INTO clients (id, uuid, nom, prenoms, telephone, source) VALUES
            (1, 'u-1', 'Kone', NULL, '01 01-01 01 01', 'ticket'),
            (2, 'u-2', NULL, 'Awa', '0101010101', 'courrier'),
            (3, 'u-3', 'Traore', NULL, '0303030303', 'courrier');
        INSERT INTO courriers (uuid, numero_courrier, agence_depart_id, ville_arrivee_id, user_id,
                               expediteur_id, destinataire_id, prix_expedition, montant_colis,
                               montant_total, statut)
            VALUES ('c-1', 'ADJ001000001', 1, 1, 1, 2, 3, 1000, 5000, 1000, 'enregistre');
    `);

    db.exec(migrations.find((m) => m.nom === '0026_fusionner_les_clients_par_numero').sql);

    assert.equal(nombre(db, 'SELECT COUNT(*) n FROM clients').n, 2, 'Les deux fiches du meme numero sont fusionnees.');
    const garde = nombre(db, 'SELECT nom, prenoms FROM clients WHERE id = 1');
    assert.equal(garde.prenoms, 'Awa', 'Ce que seul le doublon portait est repris.');
    assert.equal(nombre(db, 'SELECT expediteur_id FROM courriers WHERE uuid = ?', 'c-1').expediteur_id, 1,
        'Le courrier suit la fiche conservee.');
    assert.equal(nombre(db, `SELECT COUNT(*) n FROM courriers x LEFT JOIN clients c ON c.id = x.expediteur_id
                             WHERE x.expediteur_id IS NOT NULL AND c.id IS NULL`).n, 0, 'Aucune vente orpheline.');

    assert.throws(
        () => db.exec(`INSERT INTO clients (uuid, nom, telephone, source) VALUES ('u-4', 'Doublon', '0303030303', 'ticket')`),
        /UNIQUE/, 'La base refuse desormais un deuxieme client sur le meme numero.',
    );
    db.exec(`INSERT INTO clients (uuid, nom, telephone, source) VALUES ('u-5', 'Sans numero', NULL, 'ticket')`);
    db.exec(`INSERT INTO clients (uuid, nom, telephone, source) VALUES ('u-6', 'Sans numero aussi', NULL, 'ticket')`);
}

console.log('clients-par-numero : 5 scenarios OK');

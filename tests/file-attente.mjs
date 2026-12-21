import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { enIso, envoisEnRetard, envoyerAvecReparationVoyage, LIMITE_PAR_CYCLE, SQL_EN_ATTENTE, synchroActive, uuidVoyageDe, VoyageRefuse, voyageManquant } from '../electron/sync/fileAttente.ts';

function nouvelleFile() {
    const db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE sync_queue (
        id INTEGER PRIMARY KEY AUTOINCREMENT, entite TEXT NOT NULL, entite_uuid TEXT NOT NULL,
        operation TEXT NOT NULL DEFAULT 'create', payload TEXT NOT NULL DEFAULT '{}',
        statut TEXT NOT NULL DEFAULT 'en_attente', tentatives INTEGER NOT NULL DEFAULT 0,
        derniere_erreur TEXT, created_at TEXT, synced_at TEXT)`);
    return db;
}

function empiler(db, entite, uuid, tentatives = 0) {
    db.prepare('INSERT INTO sync_queue (entite, entite_uuid, tentatives) VALUES (?, ?, ?)').run(entite, uuid, tentatives);
}

// --- Le bug : des ventes bloquées retenaient toutes les ventes plus récentes -----------------
{
    const db = nouvelleFile();
    // LIMITE_PAR_CYCLE tickets déjà essayés et refusés en « voyage introuvable » (rejouables).
    for (let i = 0; i < LIMITE_PAR_CYCLE; i++) empiler(db, 'tickets', `bloque-${i}`, 4);
    // Puis des ventes toutes neuves, jamais essayées.
    for (let i = 0; i < 10; i++) empiler(db, 'tickets', `neuf-${i}`, 0);

    const ancienOrdre = db.prepare(`SELECT * FROM sync_queue WHERE statut = 'en_attente' ORDER BY id ASC LIMIT ?`).all(LIMITE_PAR_CYCLE);
    assert.equal(ancienOrdre.filter((l) => l.entite_uuid.startsWith('neuf-')).length, 0,
        'ancien ordre : aucune vente récente ne partait (preuve du bug)');

    const lot = db.prepare(SQL_EN_ATTENTE).all(LIMITE_PAR_CYCLE);
    assert.equal(lot.length, LIMITE_PAR_CYCLE);
    assert.equal(lot.filter((l) => l.entite_uuid.startsWith('neuf-')).length, 10, 'toutes les ventes récentes passent désormais');
    assert.deepEqual(lot.slice(0, 10).map((l) => l.entite_uuid), Array.from({ length: 10 }, (_, i) => `neuf-${i}`), 'récentes d\'abord, par ancienneté');
}

// --- Un voyage et ses tickets, tous neufs : l'ordre de création est conservé -------------------
{
    const db = nouvelleFile();
    empiler(db, 'voyages', 'v1');
    empiler(db, 'tickets', 't1');
    empiler(db, 'tickets', 't2');
    assert.deepEqual(db.prepare(SQL_EN_ATTENTE).all(50).map((l) => l.entite_uuid), ['v1', 't1', 't2'], 'le voyage part avant ses tickets');
}

// --- Les bloquées ne sont pas oubliées : elles passent dès qu'il y a de la place -----------------
{
    const db = nouvelleFile();
    empiler(db, 'tickets', 'bloque', 7);
    empiler(db, 'tickets', 'neuf', 0);
    assert.deepEqual(db.prepare(SQL_EN_ATTENTE).all(50).map((l) => l.entite_uuid), ['neuf', 'bloque']);
}

// --- Les opérations déjà synchronisées ou refusées ne reviennent pas ---------------------------
{
    const db = nouvelleFile();
    empiler(db, 'tickets', 'ok');
    empiler(db, 'tickets', 'refuse');
    empiler(db, 'tickets', 'attend');
    db.exec(`UPDATE sync_queue SET statut = 'synchronise' WHERE entite_uuid = 'ok'`);
    db.exec(`UPDATE sync_queue SET statut = 'erreur' WHERE entite_uuid = 'refuse'`);
    assert.deepEqual(db.prepare(SQL_EN_ATTENTE).all(50).map((l) => l.entite_uuid), ['attend']);
}

// --- Détection du voyage manquant ---------------------------------------------------------------
assert.equal(voyageManquant(409, 'Voyage introuvable côté admin.'), true);
assert.equal(voyageManquant(409, 'Voyage introuvable cote admin.'), true);
assert.equal(voyageManquant(409, 'Le voyage du lot n’est pas encore synchronisé.'), true);
assert.equal(voyageManquant(422, 'Voyage introuvable côté admin.'), false, 'un refus définitif ne se répare pas');
assert.equal(voyageManquant(409, 'Une opération du lot n’est pas encore synchronisée.'), false, 'pas un voyage');
assert.equal(voyageManquant(409, 'Client expéditeur ou destinataire introuvable pour ce courrier.'), false);
assert.equal(voyageManquant(500, 'Voyage introuvable côté admin.'), false);
assert.equal(voyageManquant(undefined, undefined), false);

// --- Quel voyage renvoyer ----------------------------------------------------------------------
assert.equal(uuidVoyageDe('tickets', { voyage_uuid: 'abc' }), 'abc');
assert.equal(uuidVoyageDe('courriers', { voyage_uuid: 'abc' }), 'abc');
assert.equal(uuidVoyageDe('lots_bordereaux', { voyage_uuid: 'abc' }), 'abc');
assert.equal(uuidVoyageDe('tickets', {}), null);
assert.equal(uuidVoyageDe('tickets', { voyage_uuid: '  ' }), null);
assert.equal(uuidVoyageDe('tickets_ramassage', { voyage_uuid: 'abc' }), null, 'le voyage d\'un ramassage est d\'une autre agence');
assert.equal(uuidVoyageDe('bagages', { voyage_uuid: 'abc' }), null, 'un bagage se rattache seul plus tard');

// --- Horodatages ---------------------------------------------------------------------------------
assert.equal(enIso('2026-12-11T05:42:44.000Z'), '2026-12-11T05:42:44.000Z');
assert.equal(enIso('2026-12-11 05:42:44'), '2026-12-11T05:42:44.000Z', 'SQLite = UTC');
assert.equal(enIso(null), null);
assert.equal(enIso('pas une date'), null);

// --- Réparation : la vente d'un voyage inconnu de l'admin finit par passer ------------------------
class ErreurHttp extends Error {
    constructor(statut, message) {
        super(message);
        this.statut = statut;
    }
}

function dependances({ envoi, voyage = { uuid: 'v1' }, posteClient = false, classer } = {}) {
    const appels = [];
    return {
        appels,
        deps: {
            envoyer: async (operation) => {
                appels.push(operation.entite);
                await envoi(operation, appels.length);
            },
            reponseHttp: (erreur) => (erreur instanceof ErreurHttp ? { statut: erreur.statut, message: erreur.message } : null),
            classer: classer ?? ((erreur) => ({ statut: erreur instanceof ErreurHttp && erreur.statut === 422 ? 'definitive' : 'temporaire', message: erreur.message })),
            voyagePayload: () => voyage,
            posteClient,
        },
    };
}

const ticket = { entite: 'tickets', uuid: 't1', operation: 'create', payload: { voyage_uuid: 'v1' } };

// 1. L'admin ne connaît pas le voyage : la caisse le renvoie, puis le ticket passe.
{
    const { deps, appels } = dependances({
        envoi: async (_op, n) => {
            if (n === 1) throw new ErreurHttp(409, 'Voyage introuvable côté admin.');
        },
    });
    await envoyerAvecReparationVoyage(deps, 'tickets', ticket);
    assert.deepEqual(appels, ['tickets', 'voyages', 'tickets'], 'ticket refusé → voyage renvoyé → ticket accepté');
}

// 2. Le voyage lui-même est refusé définitivement : la vente est rangée avec la VRAIE raison.
{
    const { deps } = dependances({
        envoi: async (op, n) => {
            if (n === 1) throw new ErreurHttp(409, 'Voyage introuvable côté admin.');
            if (op.entite === 'voyages') throw new ErreurHttp(422, 'Véhicule introuvable côté admin.');
        },
    });
    await assert.rejects(
        () => envoyerAvecReparationVoyage(deps, 'tickets', ticket),
        (e) => e instanceof VoyageRefuse && e.message === "Voyage refusé par l'admin : Véhicule introuvable côté admin.",
    );
}

// 3. Panne passagère pendant le renvoi du voyage : erreur d'origine, on réessaiera au prochain cycle.
{
    const origine = new ErreurHttp(409, 'Voyage introuvable côté admin.');
    const { deps, appels } = dependances({
        envoi: async (op, n) => {
            if (n === 1) throw origine;
            if (op.entite === 'voyages') throw new ErreurHttp(500, 'Erreur serveur');
        },
    });
    await assert.rejects(() => envoyerAvecReparationVoyage(deps, 'tickets', ticket), (e) => e === origine);
    assert.deepEqual(appels, ['tickets', 'voyages'], 'le ticket n\'est pas renvoyé tant que son voyage manque');
}

// 4. La caisse n'a pas ce voyage : rien à renvoyer, l'erreur d'origine remonte.
{
    const origine = new ErreurHttp(409, 'Voyage introuvable côté admin.');
    const { deps, appels } = dependances({ voyage: null, envoi: async () => { throw origine; } });
    await assert.rejects(() => envoyerAvecReparationVoyage(deps, 'tickets', ticket), (e) => e === origine);
    assert.deepEqual(appels, ['tickets']);
}

// 5. Poste en mode « client » : le poste serveur gère les voyages, on ne les renvoie pas d'ici.
{
    const origine = new ErreurHttp(409, 'Voyage introuvable côté admin.');
    const { deps, appels } = dependances({ posteClient: true, envoi: async () => { throw origine; } });
    await assert.rejects(() => envoyerAvecReparationVoyage(deps, 'tickets', ticket), (e) => e === origine);
    assert.deepEqual(appels, ['tickets']);
}

// 6. Une autre erreur (client manquant, réseau coupé, 500...) n'est jamais « réparée ».
for (const erreur of [new ErreurHttp(409, 'Client expéditeur ou destinataire introuvable.'), new ErreurHttp(500, 'Boum'), new Error('ECONNRESET')]) {
    const { deps, appels } = dependances({ envoi: async () => { throw erreur; } });
    await assert.rejects(() => envoyerAvecReparationVoyage(deps, 'tickets', ticket), (e) => e === erreur);
    assert.deepEqual(appels, ['tickets']);
}

// 7. Succès du premier coup : un seul envoi, le voyage n'est pas touché.
{
    const { deps, appels } = dependances({ envoi: async () => {} });
    await envoyerAvecReparationVoyage(deps, 'tickets', ticket);
    assert.deepEqual(appels, ['tickets']);
}

// --- Interrupteur de synchronisation : ACTIVE par défaut, coupée seulement sur ordre explicite ------
assert.equal(synchroActive(null), true, 'caisse neuve : active');
assert.equal(synchroActive(undefined), true);
assert.equal(synchroActive(''), true, 'valeur vide ou illisible : on n\'éteint jamais par accident');
assert.equal(synchroActive('1'), true);
assert.equal(synchroActive('true'), true);
assert.equal(synchroActive('off'), true, 'seul \'0\' coupe : pas d\'interprétation hasardeuse');
assert.equal(synchroActive('0'), false);

// --- Alerte « envois en retard » -------------------------------------------------------------------
const t0 = new Date('2026-12-21T12:00:00.000Z');
const avant = (minutes) => new Date(t0.getTime() - minutes * 60_000).toISOString();
const cas = (enAttente, attente, envoi, active = true) =>
    envoisEnRetard({ active, enAttente, plusAncienAt: avant(attente), dernierEnvoiAt: envoi === null ? null : avant(envoi), maintenant: t0 });
assert.equal(cas(1, 121, 121), true, 'une seule vente suffit, après 2 h');
assert.equal(cas(1, 119, 119), false, 'pas avant 2 h');
assert.equal(cas(1, 600, null), true, 'jamais aucun envoi réussi');
assert.equal(cas(1, 1, 900), false, 'vente à l\'instant (lendemain matin) : elle est en route');
assert.equal(cas(8, 300, 5), false, 'des envois passent : un élément bloqué n\'est pas une coupure');
assert.equal(cas(8, 180, 180, false), false, 'mode test : le bandeau rouge suffit');
assert.equal(cas(0, 300, 300), false);

console.log('file-attente: OK');

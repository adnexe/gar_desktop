// Le mobile money des quatre modules, côté poste : une vente en attente de paiement
// ne compte nulle part et ne part jamais vers admin. Admin est simulé.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const racine = fileURLToPath(new URL('..', import.meta.url));
const dossier = mkdtempSync(join(tmpdir(), 'gar-paiement-'));

// Ce qui demande Electron ou le réseau est remplacé ; tout le reste est le vrai code du poste.
const faux = {
    'database/connection': `
        import { DatabaseSync } from 'node:sqlite';
        export const sql = new DatabaseSync(':memory:');
        let profondeur = 0;
        const db = {
            prepare: (q) => sql.prepare(q),
            exec: (q) => sql.exec(q),
            transaction: (fn) => (...args) => {
                const point = 'p' + ++profondeur;
                sql.exec('SAVEPOINT ' + point);
                try { const r = fn(...args); sql.exec('RELEASE ' + point); return r; }
                catch (e) { sql.exec('ROLLBACK TO ' + point); sql.exec('RELEASE ' + point); throw e; }
                finally { profondeur--; }
            },
        };
        export const getDb = () => db;`,
    electron: `export const net = { isOnline: () => true }; export const app = { getPath: () => '.', isPackaged: false, getVersion: () => '0' };`,
    apiClient: `
        export const appels = [];
        export const reglage = { refus: null };
        export async function paiementBilletAdmin(token, action, corps) {
            appels.push({ action, corps });
            if (!action && reglage.refus) throw new Error(reglage.refus);
            return { etat: 'en_attente' };
        }`,
    'sync/SyncEngine': `export const syncEngine = { runCycle: async () => {} };`,
    logger: `export const logger = { info() {}, warn() {}, error() {} };`,
};

await build({
    stdin: {
        contents: `
            export { paiementBilletService as paiement } from './electron/services/PaiementBilletService';
            export { BagageService } from './electron/services/BagageService';
            export { CourrierService } from './electron/services/CourrierService';
            export { CourrierInternationalService } from './electron/services/CourrierInternationalService';
            export { migrations } from './electron/database/migrations';
            export { sql } from './electron/database/connection';
            export { appels, reglage } from './electron/apiClient';`,
        resolveDir: racine, loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'esm', outfile: join(dossier, 'poste.mjs'), logLevel: 'error',
    plugins: [{
        name: 'faux',
        setup(b) {
            b.onResolve({ filter: /^electron$|(database\/connection|apiClient|sync\/SyncEngine|\/logger)$/ }, (a) => {
                const nom = a.path === 'electron' ? 'electron' : Object.keys(faux).find((cle) => a.path.endsWith(cle));
                return { path: nom, namespace: 'faux' };
            });
            b.onLoad({ filter: /.*/, namespace: 'faux' }, (a) => ({ contents: faux[a.path], loader: 'js', resolveDir: racine }));
        },
    }],
});

const poste = await import(pathToFileURL(join(dossier, 'poste.mjs')).href);
const { paiement, sql, appels, reglage } = poste;
for (const m of poste.migrations) sql.exec(m.sql);
sql.exec('PRAGMA foreign_keys = OFF');

const inserer = (table, ligne) => {
    const colonnes = Object.keys(ligne);
    const connues = sql.prepare(`PRAGMA table_info(${table})`).all();
    // Les colonnes obligatoires que le test ne précise pas reçoivent une valeur neutre.
    for (const c of connues) {
        if (c.notnull && c.dflt_value === null && !c.pk && !colonnes.includes(c.name)) {
            ligne[c.name] = /INT|REAL|NUM/i.test(c.type) ? 0 : 'x';
            colonnes.push(c.name);
        }
    }
    sql.prepare(`INSERT INTO ${table} (${colonnes}) VALUES (${colonnes.map(() => '?')})`).run(...colonnes.map((c) => ligne[c]));
};

inserer('villes', { id: 1, uuid: 'ville-1', nom: 'Abidjan' });
inserer('villes', { id: 2, uuid: 'ville-2', nom: 'Bouaké' });
inserer('agences', { id: 1, uuid: 'gare-1', ville_id: 1, nom: 'Adjamé', actif: 1, code_ticket: 'ADJ' });
inserer('users', { id: 7, uuid: 'caissier-7', name: 'Caissier', number: '0701', password: '!', role: 'chef_gare', actif: 1 });
const config = (cle, valeur) => sql.prepare('INSERT OR REPLACE INTO config (cle, valeur) VALUES (?, ?)').run(cle, valeur);
config('api_token', 'jeton');
config('licence_code_poste', '01');

const commun = { agenceId: 1, userId: 7, agentId: null };
const colis = [{ nom: 'Carton', type: 'petit', quantite: 1, prix: 10000, poidsKg: 2 }];
const personnes = { expediteur: { nom: 'Koné', telephone: '0700000002' }, destinataire: { nom: 'Bamba', telephone: '0700000003' } };

const cas = {
    bagage: {
        table: 'bagages', statut: 'statut_paiement', valide: 'paye', service: new poste.BagageService(), rapport: 'montant_total',
        demande: { ...commun, code: null, villeArriveeId: 2, voyageId: null, client: { nom: 'Awa', telephone: '0700000001' }, description: 'Sac', valeur: null, montant: 2000 },
    },
    courrier: {
        table: 'courriers', statut: 'statut', valide: 'enregistre', service: new poste.CourrierService(), rapport: 'montant_total',
        demande: { ...commun, villeArriveeId: 2, agenceArriveeId: null, voyageId: null, prixExpedition: 2000, ...personnes, colis },
    },
    courrier_international: {
        table: 'courriers_internationaux', statut: 'statut', valide: 'enregistre', service: new poste.CourrierInternationalService(), rapport: 'montant_total',
        demande: { ...commun, paysDestinationId: null, villeDestinationId: null, paysDestination: 'Mali', villeDestination: 'Bamako', modeFacturation: 'par_kilo', fraisExpedition: 2000, valeurColis: 10000, ...personnes, colis },
    },
};

for (const [module, c] of Object.entries(cas)) {
    const enFile = () => sql.prepare('SELECT COUNT(*) AS n FROM sync_queue WHERE entite = ?').get(c.table).n;
    const etat = (uuid) => sql.prepare(`SELECT ${c.statut} AS statut, mode_paiement FROM ${c.table} WHERE uuid = ?`).get(uuid);

    // En attente : visible à part, absente des ventes du jour et de l'envoi vers admin.
    const { recu } = await paiement.lancer(c.demande, '0700000001', module);
    assert.deepEqual({ ...etat(recu.uuid) }, { statut: 'impression_en_attente', mode_paiement: 'mobile_money' }, module);
    assert.equal(enFile(), 0, `${module} : une vente non payée ne part pas vers admin`);
    assert.equal(c.service.duJour(1).length, 0, module);
    assert.equal(paiement.enAttente(7, module).length, 1, module);
    assert.equal(paiement.enAttente(7, module)[0].total, 2000, module);
    const envoye = appels.at(-1).corps;
    assert.deepEqual([envoye.module, envoye.montant, envoye.user_uuid, envoye.ticket_uuid], [module, 2000, 'caissier-7', recu.uuid]);
    assert.ok(envoye.numero_ticket && envoye.trajet, module);

    // Payée puis imprimée : elle compte, en mobile money, et part vers admin.
    assert.equal(c.service.confirmerImpression(recu.uuid), true, module);
    assert.equal(etat(recu.uuid).statut, c.valide, module);
    assert.equal(enFile(), 1, module);
    assert.equal(c.service.duJour(1)[0].mode_paiement, 'mobile_money', module);
    assert.equal(c.service.rapportFinDeCaisse(1).mobile_money_total, 2000, module);
    assert.equal(paiement.enAttente(7, module).length, 0, module);

    // Annulée : ni comptée, ni envoyée.
    const autre = (await paiement.lancer(c.demande, '0700000001', module)).recu;
    await paiement.annuler(autre.uuid, module);
    assert.equal(etat(autre.uuid).statut, 'annule', module);

    // Admin refuse : la vente est retirée, rien ne reste en attente.
    reglage.refus = 'Le montant doit être d\'au moins 100 F.';
    await assert.rejects(paiement.lancer(c.demande, '0700000001', module), /au moins 100 F/);
    reglage.refus = null;
    assert.equal(paiement.enAttente(7, module).length, 0, module);
    assert.equal(enFile(), 1, `${module} : seule la vente payée est partie`);
}

await assert.rejects(paiement.lancer(cas.bagage.demande, '0700000001', 'users'), /inconnu/);

rmSync(dossier, { recursive: true, force: true });
console.log('Mobile money (bagages, courriers, courriers internationaux) : OK');

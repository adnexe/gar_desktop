import assert from 'node:assert/strict';
import { viderEnBoucle } from '../electron/sync/fileAttente.ts';
import { nomTacheSynchro, xmlTacheSynchro } from '../electron/sync/tacheSynchro.ts';

async function vider(restantsApresChaqueLot, continuer = () => true, depart = 120) {
    let restant = depart;
    let lots = 0;
    await viderEnBoucle({
        compterEnAttente: () => restant,
        envoyerUnLot: async () => { restant = restantsApresChaqueLot[lots++]; },
        continuer,
    });
    return lots;
}

assert.equal(await vider([70, 20, 0]), 3, 'tous les lots partent');
assert.equal(await vider([120]), 1, 'rien ne passe : un seul essai');
assert.equal(await vider([70, 70]), 2, 'arrêt dès que la file ne diminue plus');
assert.equal(await vider([], () => true, 0), 0, 'file vide : aucun appel');
assert.equal(await vider([70], () => false), 0, 'synchro coupée ou caisse ouverte : aucun envoi');

const xml = xmlTacheSynchro({ commande: 'C:\\Program Files\\A & B\\Adnexe transport.exe', compte: 'POSTE\\caisse' });
assert.match(xml, /<Command>C:\\Program Files\\A &amp; B\\Adnexe transport\.exe<\/Command>/);
assert.match(xml, /<Arguments>--synchro-seule<\/Arguments>/);
assert.match(xml, /<Interval>PT15M<\/Interval>/);
assert.match(xml, /<ExecutionTimeLimit>PT0S<\/ExecutionTimeLimit>/);
assert.match(xml, /<DisallowStartIfOnBatteries>false</);
assert.equal(nomTacheSynchro('caisse'), 'AdnexeSynchro-caisse');
assert.equal(nomTacheSynchro('a\\b/c'), 'AdnexeSynchro-a_b_c');

console.log('Tâche de synchronisation en arrière-plan : OK');

import { app, BrowserWindow, Menu, powerMonitor } from 'electron';
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { getDb } from './database/connection';
import { migrer } from './database/migrate';
import { enregistrerIpc } from './ipc';
import { logger } from './logger';
import { localNetworkService } from './services/LocalNetworkService';
import { updateService } from './services/UpdateService';
import { syncEngine } from './sync/SyncEngine';
import { posteSuiviService } from './services/PosteSuiviService';
import { installerTacheSynchro } from './services/TacheSynchroService';
import { ARGUMENT_SYNCHRO_SEULE } from './sync/tacheSynchro';

const estDev = !app.isPackaged;
let fermetureEnCours = false;
// Lancement par la tâche planifiée Windows : envoyer les données, sans fenêtre.
const envoiSeul = process.argv.includes(ARGUMENT_SYNCHRO_SEULE);
let caisseDemarree = false;

// L'app s'appelait « gar-desktop » avant d'être renommée « Adnexe Transport » :
// le dossier de données a changé avec le nom. Au premier lancement sous le
// nouveau nom, on rapatrie la base SQLite existante pour ne rien perdre
// (configuration de l'agence, ventes non synchronisées...).
function migrerDonneesAncienNom(): void {
    const ancienDossier = join(app.getPath('appData'), 'gar-desktop');
    const nouveauDossier = app.getPath('userData');
    const dbNouvelle = join(nouveauDossier, 'gar-desktop.sqlite3');

    if (ancienDossier === nouveauDossier || existsSync(dbNouvelle) || !existsSync(ancienDossier)) {
        return;
    }

    for (const fichier of readdirSync(ancienDossier)) {
        if (fichier.startsWith('gar-desktop.sqlite3')) {
            copyFileSync(join(ancienDossier, fichier), join(nouveauDossier, fichier));
        }
    }

    logger.info(`Base locale migrée depuis ${ancienDossier}.`);
}

// Icône Adnexe Transport : fenêtre/barre des tâches sur Windows et Linux.
// Une fois l'app packagée, electron-builder détecte automatiquement
// build/icon.ico (Windows) et build/icon.icns (macOS) pour l'installateur.
const cheminIcone = join(app.getAppPath(), 'build/icon.png');

function creerFenetre(): void {
    const fenetre = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 1024,
        minHeight: 700,
        title: 'Adnexe Transport — Caisse',
        icon: cheminIcone,
        // Fenêtre cachée tant que le renderer n'a pas fini son premier rendu :
        // évite l'écran blanc au lancement (le temps que Vue + SQLite chargent).
        show: false,
        backgroundColor: '#0a0a0a',
        webPreferences: {
            preload: join(__dirname, '../preload/index.mjs'),
            contextIsolation: true,
            nodeIntegration: false,
            // Le preload est en ESM (package.json "type": "module") : Electron
            // exige de désactiver le sandbox pour charger un preload ESM.
            // contextIsolation reste actif, donc l'isolation renderer/main l'est aussi.
            sandbox: false,
            backgroundThrottling: false,
        },
    });

    fenetre.once('ready-to-show', () => {
        fenetre.show();
    });
    fenetre.webContents.on('render-process-gone', () => posteSuiviService.deconnecter());
    fenetre.webContents.on('did-start-navigation', (details) => {
        if (details.isMainFrame && !details.isSameDocument) posteSuiviService.deconnecter();
    });

    // Les erreurs JS du renderer (Vue, réseau...) sont invisibles dans le
    // terminal par défaut ; on les relaie vers le logger pour le support.
    fenetre.webContents.on('console-message', (details) => {
        if (details.level === 'warning' || details.level === 'error') {
            logger.warn(`[renderer] ${details.message} (${details.sourceId}:${details.lineNumber})`);
        }
    });

    if (estDev && process.env.ELECTRON_RENDERER_URL) {
        fenetre.loadURL(process.env.ELECTRON_RENDERER_URL);
        fenetre.webContents.openDevTools();
    } else {
        fenetre.loadFile(join(__dirname, '../renderer/index.html'));
    }
}

function preparerBase(): void {
    migrerDonneesAncienNom();
    // Une mise à jour peut ajouter des tables utilisées dès le premier écran.
    // Le schéma doit donc être prêt avant les IPC, le réseau et la synchro.
    migrer(getDb());
}

function demarrerCaisse(): void {
    if (fermetureEnCours) return;

    if (caisseDemarree) {
        const fenetre = BrowserWindow.getAllWindows()[0];
        if (!fenetre) return creerFenetre();
        if (fenetre.isMinimized()) fenetre.restore();
        fenetre.focus();
        return;
    }

    caisseDemarree = true;
    // Pas de barre de menu (File/Edit/View/Window) : app de caisse plein écran.
    Menu.setApplicationMenu(null);
    preparerBase();

    // En dev sur macOS, le Dock affiche l'icône Electron par défaut ;
    // packagée, l'app utilise build/icon.icns.
    if (estDev && process.platform === 'darwin') {
        app.dock?.setIcon(cheminIcone);
    }

    enregistrerIpc();
    posteSuiviService.demarrer();
    powerMonitor.on('suspend', () => posteSuiviService.suspendre());
    powerMonitor.on('resume', () => posteSuiviService.reprendre());
    void localNetworkService.demarrerDepuisConfig().catch((erreur) => {
        logger.warn('Serveur local non démarré.', erreur);
    });
    void localNetworkService.connecterClientDepuisConfig().catch((erreur) => {
        logger.warn('Connexion au poste client non tentée.', erreur);
    });
    syncEngine.demarrer();
    // Pas de vérification de mise à jour en dev : il n'y a rien à publier
    // depuis un poste de développement, et ça éviterait des essais inutiles
    // vers le serveur de production.
    if (!estDev) updateService.demarrer();
    creerFenetre();
    installerTacheSynchro();

    app.on('activate', () => {
        if (fermetureEnCours) return;
        if (BrowserWindow.getAllWindows().length === 0) creerFenetre();
    });
}

async function demarrerEnvoiSeul(): Promise<void> {
    // Filet de sécurité : la tâche Windows n'a volontairement aucune limite de durée.
    setTimeout(() => {
        if (!caisseDemarree) app.exit(0);
    }, 8 * 60_000);

    try {
        preparerBase();
        await syncEngine.viderFile(5 * 60_000);
    } catch (erreur) {
        logger.warn('Envoi en arrière-plan interrompu.', erreur);
    }

    // app.exit et non app.quit : rien d'autre n'a été démarré, rien à nettoyer.
    // Si la caisse a été ouverte pendant l'envoi, ce processus est devenu la caisse.
    if (!caisseDemarree) app.exit(0);
}

// Une seule instance par compte Windows : deux caisses se disputeraient la même base.
if (!app.requestSingleInstanceLock()) {
    app.exit(0);
} else {
    app.on('second-instance', (_event, argv) => {
        // La tâche Windows pendant que la caisse tourne déjà : rien à faire.
        if (argv.includes(ARGUMENT_SYNCHRO_SEULE)) return;
        void app.whenReady().then(demarrerCaisse);
    });
    void app.whenReady().then(() => (envoiSeul ? demarrerEnvoiSeul() : demarrerCaisse()));
}

app.on('window-all-closed', () => {
    app.quit();
});

app.on('before-quit', (event) => {
    // En « envoi seul » (arrêt de Windows pendant un envoi), aucun service à fermer.
    if (fermetureEnCours || !caisseDemarree) return;

    event.preventDefault();
    fermetureEnCours = true;
    // Relancer la caisse pendant qu'elle se ferme doit toujours l'ouvrir.
    app.releaseSingleInstanceLock();

    void nettoyerAvantFermeture().finally(() => {
        app.quit();
    });
});

process.on('uncaughtException', (erreur) => {
    logger.error('Erreur non interceptée', erreur);
});

async function nettoyerAvantFermeture(): Promise<void> {
    syncEngine.arreter();
    await posteSuiviService.arreter();

    try {
        await localNetworkService.arreter();
    } catch (erreur) {
        logger.warn('Nettoyage du réseau local incomplet.', erreur);
    }
}

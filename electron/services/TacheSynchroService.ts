import { app } from 'electron';
import { execFile } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { logger } from '../logger';
import { nomTacheSynchro, xmlTacheSynchro } from '../sync/tacheSynchro';

/**
 * Crée (ou remplace) la tâche planifiée Windows qui relance la caisse en mode
 * « envoi seul » quand elle est fermée. Sans droits administrateur. Appelée à
 * chaque ouverture : une tâche supprimée ou un dossier déplacé est réparé.
 */
export function installerTacheSynchro(): void {
    // La version portable s'exécute depuis un dossier temporaire : la tâche
    // pointerait vers un programme qui n'existe plus.
    if (process.platform !== 'win32' || !app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return;

    try {
        const utilisateur = userInfo().username;
        const compte = process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${utilisateur}` : utilisateur;
        const fichier = join(app.getPath('userData'), 'tache-synchro.xml');
        writeFileSync(fichier, `\ufeff${xmlTacheSynchro({ commande: process.execPath, compte })}`, 'utf16le');

        const schtasks = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'schtasks.exe');
        execFile(schtasks, ['/Create', '/TN', nomTacheSynchro(utilisateur), '/XML', fichier, '/F'], { windowsHide: true }, (erreur) => {
            if (erreur) logger.warn('Tâche de synchronisation en arrière-plan non créée.', erreur);
        });
    } catch (erreur) {
        logger.warn('Tâche de synchronisation en arrière-plan non créée.', erreur);
    }
}

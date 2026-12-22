// Définition de la tâche planifiée Windows « envoyer quand la caisse est fermée »
// (aucune dépendance : testable seule).

export const ARGUMENT_SYNCHRO_SEULE = '--synchro-seule';
export const INTERVALLE_MINUTES = 15;

export function nomTacheSynchro(utilisateur: string): string {
    // Une tâche par compte Windows : chacun a sa propre base locale.
    return `AdnexeSynchro-${utilisateur.replace(/[\\/:*?"<>|]/g, '_')}`;
}

const echapper = (texte: string): string =>
    texte.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function xmlTacheSynchro({ commande, compte }: { commande: string; compte: string }): string {
    // ExecutionTimeLimit à PT0S (aucune limite) : si la caissière ouvre la caisse
    // pendant un envoi, c'est CE processus qui devient la caisse, et Windows ne
    // doit pas le fermer. La durée d'un envoi est limitée par l'application.
    // Priority 5 (normale) pour la même raison : le défaut (7) ralentirait la caisse.
    return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <TimeTrigger>
      <Repetition>
        <Interval>PT${INTERVALLE_MINUTES}M</Interval>
      </Repetition>
      <StartBoundary>2026-01-01T00:00:00</StartBoundary>
      <Enabled>true</Enabled>
    </TimeTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${echapper(compte)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>false</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>5</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${echapper(commande)}</Command>
      <Arguments>${ARGUMENT_SYNCHRO_SEULE}</Arguments>
    </Exec>
  </Actions>
</Task>
`;
}

; Ajouts à l'installateur Windows (inclus automatiquement par electron-builder).

; Désinstallation : supprimer la tâche planifiée « envoi en arrière-plan ».
; Pas pendant une mise à jour, qui désinstalle l'ancienne version au passage.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    Push $0
    ReadEnvStr $0 USERNAME
    nsExec::Exec '"$SYSDIR\schtasks.exe" /Delete /TN "AdnexeSynchro-$0" /F'
    Pop $0
    Pop $0
  ${endIf}
!macroend

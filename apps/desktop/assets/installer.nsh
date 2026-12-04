; Extra steps for the NSIS installer (electron-builder `nsis.include`).

; The Start Menu shortcut must show the same picture as HostBridge.exe (the Task Manager picture).
; Windows shows the icon of a Start Menu shortcut for the running app in Task Manager, so a shortcut
; with another icon would replace the exe's icon there. The installer has already created the
; shortcut when this runs; creating it again also fixes a shortcut left by an earlier version.
!macro customInstall
  ${if} ${FileExists} "$newStartMenuLink"
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  ${endIf}
!macroend

; Remove the hostbridge:// link registration the app wrote at runtime (ADR-0007).
!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\hostbridge"
!macroend

; Extra steps for the NSIS installer (electron-builder `nsis.include`).

; HostBridge.exe carries the Task Manager picture. The Start Menu shortcut shows the app picture.
; The installer has already created the shortcut when this runs.
!macro customInstall
  ${if} ${FileExists} "$newStartMenuLink"
    CreateShortCut "$newStartMenuLink" "$appExe" "" "$INSTDIR\resources\app.ico" 0 "" "" "${APP_DESCRIPTION}"
    ClearErrors
    WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
  ${endIf}
!macroend

; Remove the hostbridge:// link registration the app wrote at runtime (ADR-0007).
!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\hostbridge"
!macroend

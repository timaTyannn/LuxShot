; LuxShot's additions to Tauri's NSIS installer (tauri.conf.json bundle.windows.nsis.installerHooks).

; Uninstalling: «start with Windows» goes with the app, and with «Delete the application data» ticked
; the settings and logs go too (%APPDATA%\LuxShot). An update keeps both.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "LuxShot"
    ${If} $DeleteAppDataCheckboxState = 1
      RMDir /r "$APPDATA\LuxShot"
    ${EndIf}
  ${EndIf}
!macroend

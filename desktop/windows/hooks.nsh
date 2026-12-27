; Utazora was called Agent Hub up to 4.4. Its installer has its own name, so without this
; the old app would stay next to the new one. Rooms and settings live elsewhere and are kept.
!macro NSIS_HOOK_PREINSTALL
  Push $R7
  Push $R8
  Push $R9
  ReadRegStr $R7 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Agent Hub" "UninstallString"
  ReadRegStr $R8 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Agent Hub" "InstallLocation"
  StrCmp $R7 "" utazora_no_old_app
  StrCpy $R9 $R8 1
  StrCmp $R9 '"' 0 +2
    StrCpy $R8 $R8 -1 1
  StrCmp $R8 "" utazora_no_old_app
  DetailPrint "Replacing Agent Hub"
  ; _?= makes the installer wait for the old uninstaller. It has to come last, without quotes.
  ExecWait '$R7 /S _?=$R8'
  Delete "$R8\uninstall.exe"
  RMDir "$R8"
  utazora_no_old_app:
  Pop $R9
  Pop $R8
  Pop $R7
!macroend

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
  ; Its shortcuts went with it. An update leaves shortcuts out, so this one counts as a first install.
  StrCpy $UpdateMode 0
  utazora_no_old_app:

  ; An AI app that is open keeps this Node file in use, and Windows then refuses to replace it.
  ; It may be renamed while in use, so the old one steps aside and goes once nobody uses it.
  Delete "$INSTDIR\runtime\node\x64\node-old-*.exe"
  IfFileExists "$INSTDIR\runtime\node\x64\node.exe" 0 utazora_node_aside
  StrCpy $R9 0
  utazora_next_name:
  IntOp $R9 $R9 + 1
  IntCmp $R9 50 utazora_node_aside 0 utazora_node_aside
  IfFileExists "$INSTDIR\runtime\node\x64\node-old-$R9.exe" utazora_next_name
  Rename "$INSTDIR\runtime\node\x64\node.exe" "$INSTDIR\runtime\node\x64\node-old-$R9.exe"
  Delete "$INSTDIR\runtime\node\x64\node-old-$R9.exe"
  utazora_node_aside:
  Pop $R9
  Pop $R8
  Pop $R7
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ; The room goes on when the window closes. While it runs, its folder and the rooms cannot be deleted.
  ${If} $UpdateMode <> 1
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    ExecWait '"$INSTDIR\${MAINBINARYNAME}.exe" --stop-room'
  ${EndIf}
  Delete /REBOOTOK "$INSTDIR\runtime\node\x64\node-old-*.exe"
!macroend

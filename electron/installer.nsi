!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "extractAppPackage.nsh"
Name "Просто созвон"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Prosto Sozvon"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "InstallLocation"
SetCompressor lzma
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Prosto Sozvon.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Russian"
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--updated" $R1
  ${IfNot} ${Errors}
    StrCpy $R2 0
    wait_for_exit:
      nsProcess::_FindProcess "Prosto Sozvon.exe"
      Pop $R0
      ${If} $R0 == 0
        IntOp $R2 $R2 + 1
        ${If} $R2 >= 40
          Abort
        ${EndIf}
        Sleep 500
        Goto wait_for_exit
      ${EndIf}
  ${EndIf}
FunctionEnd

Function .onInstSuccess
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "--force-run" $R1
  ${IfNot} ${Errors}
    Exec '"$INSTDIR\Prosto Sozvon.exe"'
  ${EndIf}
FunctionEnd

Section "Просто созвон"
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  InitPluginsDir
  SetCompress off
  File /oname=$PLUGINSDIR\app.7z "${APP_64}"
  SetCompress auto
  !insertmacro extractUsing7za "$PLUGINSDIR\app.7z"
  File /oname=app.ico "${PROJECT_DIR}/electron/icon.ico"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  !insertmacro customInstall
  CreateDirectory "$SMPROGRAMS\Просто созвон"
  CreateShortcut "$SMPROGRAMS\Просто созвон\Просто созвон.lnk" "$INSTDIR\Prosto Sozvon.exe" "" "$INSTDIR\app.ico"
  CreateShortcut "$DESKTOP\Просто созвон.lnk" "$INSTDIR\Prosto Sozvon.exe" "" "$INSTDIR\app.ico"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayName" "Просто созвон"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayIcon" "$INSTDIR\app.ico"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  !include "${PROJECT_DIR}/electron/uninstall-files.nsh"
  Delete "$INSTDIR\app.ico"
  Delete "$INSTDIR\Uninstall.exe"
  !insertmacro customUnInstall
  RMDir "$INSTDIR"
  Delete "$DESKTOP\Просто созвон.lnk"
  Delete "$SMPROGRAMS\Просто созвон\Просто созвон.lnk"
  RMDir "$SMPROGRAMS\Просто созвон"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"
SectionEnd

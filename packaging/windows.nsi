Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!define LABEL "GMN Panel"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\GMNPanel"
Name "${LABEL}"
OutFile "GMN-Panel-${VERSION}-Windows-${ARCH}-Setup.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\GMN Panel"
SetCompressor zlib
ShowInstDetails nevershow
ShowUninstDetails nevershow
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${LABEL}"
VIAddVersionKey "FileDescription" "GMN Panel ${ARCH} Setup"
VIAddVersionKey "CompanyName" "frostmoon-rui"
VIAddVersionKey "LegalCopyright" "frostmoon-rui"
VIAddVersionKey "FileVersion" "${VERSION}"
!define MUI_ICON "panel.ico"
!define MUI_UNICON "panel.ico"
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\GMN-Panel.exe"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  SetShellVarContext current
  SetRegView 64
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\GMN Panel"
!if "${ARCH}" == "arm64"
  ${IfNot} ${IsNativeARM64}
!else
  ${IfNot} ${IsNativeAMD64}
!endif
    MessageBox MB_OK|MB_ICONSTOP "This installer requires Windows ${ARCH}." /SD IDOK
    SetErrorLevel 2
    Abort
  ${EndIf}
  IfFileExists "$INSTDIR\GMN-Panel.exe" 0 done
  IfFileExists "$INSTDIR\Uninstall.exe" done
  MessageBox MB_OK|MB_ICONSTOP "An unmanaged copy already exists here. Move it before installing." /SD IDOK
  SetErrorLevel 3
  Abort
  done:
FunctionEnd

!macro CheckRunning
  IfFileExists "$INSTDIR\GMN-Panel.exe" 0 ready
  ClearErrors
  FileOpen $0 "$INSTDIR\GMN-Panel.exe" a
  IfErrors busy
  FileClose $0
  Goto ready
  busy:
  MessageBox MB_OK|MB_ICONSTOP "Close GMN Panel before continuing." /SD IDOK
  SetErrorLevel 4
  Abort
  ready:
!macroend

Section "GMN Panel"
  !insertmacro CheckRunning
  SetOutPath "$INSTDIR"
  File /r "payload\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\GMN Panel.lnk" "$INSTDIR\GMN-Panel.exe" "" "$INSTDIR\panel.ico"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${LABEL}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "frostmoon-rui"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\panel.ico"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  SetRegView 64
  !insertmacro CheckRunning
  !include "remove.nsh"
  Delete "$SMPROGRAMS\GMN Panel.lnk"
  DeleteRegKey HKCU "${KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd

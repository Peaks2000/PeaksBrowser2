; This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

Unicode true
Name "PeaksBrowser2"
OutFile "${SETUP_FILE}"
InstallDir "$LOCALAPPDATA\Programs\PeaksBrowser2"
InstallDirRegKey HKCU "Software\Peaks2000\PeaksBrowser2" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show

!include "MUI2.nsh"
!include "x64.nsh"

!define INSTALL_REG "Software\Peaks2000\PeaksBrowser2"
!define UNINSTALL_REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\PeaksBrowser2"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TEXT "Setup installs PeaksBrowser2 for your Windows account. It needs an internet connection to download and verify the browser runtime."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\peaksbrowser2.exe"
!define MUI_FINISHPAGE_RUN_NOTCHECKED
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "PeaksBrowser2"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "PeaksBrowser2 Setup Wizard"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "CompanyName" "Peaks2000"
VIAddVersionKey /LANG=${LANG_ENGLISH} "LegalCopyright" "Peaks2000"

Function .onInit
  ${IfNot} ${RunningX64}
    IfSilent +2
    MessageBox MB_ICONSTOP "PeaksBrowser2 needs 64-bit Windows."
    SetErrorLevel 1
    Quit
  ${EndIf}
FunctionEnd

Function CheckInstallDirectory
  IfFileExists "$INSTDIR\*.*" 0 valid
  ReadRegStr $0 HKCU "${INSTALL_REG}" "InstallDir"
  StrCmp $0 "$INSTDIR" valid
  Abort
valid:
FunctionEnd

Function .onVerifyInstDir
  Call CheckInstallDirectory
FunctionEnd

Section "PeaksBrowser2"
  Call CheckInstallDirectory
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "${WINDOWS_SOURCE}\prepare-runtime.ps1"
  File "${EXTRACTOR_DIR}\7z.exe"
  File "${EXTRACTOR_DIR}\7z.dll"
  DetailPrint "Downloading and verifying the browser runtime..."
  ClearErrors
  ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "$PLUGINSDIR\prepare-runtime.ps1" -Destination "$PLUGINSDIR\runtime" -Extractor "$PLUGINSDIR\7z.exe"' $0
  IfErrors runtime_failed
  StrCmp $0 0 runtime_ready
runtime_failed:
  FileOpen $1 "$PLUGINSDIR\runtime-failure.txt" r
  IfErrors +3
  FileRead $1 $2
  FileClose $1
  DetailPrint "$2"
  IfSilent +2
  MessageBox MB_ICONSTOP "Setup could not download or verify the browser runtime. $2"
  SetErrorLevel 2
  Abort
runtime_ready:
  SetOutPath "$INSTDIR"
  CreateDirectory "$INSTDIR\runtime-new"
  ClearErrors
  CopyFiles /SILENT "$PLUGINSDIR\runtime\*.*" "$INSTDIR\runtime-new"
  IfErrors install_failed
  IfFileExists "$INSTDIR\runtime-new\gecko-runtime.exe" 0 install_failed
  IfFileExists "$INSTDIR\runtime\*.*" 0 activate
  ClearErrors
  Rename "$INSTDIR\runtime" "$INSTDIR\runtime-previous"
  IfErrors install_failed
activate:
  ClearErrors
  Rename "$INSTDIR\runtime-new" "$INSTDIR\runtime"
  IfErrors restore_previous
  RMDir /r "$INSTDIR\runtime-previous"

  File /r "${PAYLOAD_DIR}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  SetShellVarContext current
  CreateDirectory "$SMPROGRAMS\PeaksBrowser2"
  CreateShortcut "$SMPROGRAMS\PeaksBrowser2\PeaksBrowser2.lnk" "$INSTDIR\peaksbrowser2.exe"
  WriteRegStr HKCU "${INSTALL_REG}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_REG}" "DisplayName" "PeaksBrowser2"
  WriteRegStr HKCU "${UNINSTALL_REG}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_REG}" "Publisher" "Peaks2000"
  WriteRegStr HKCU "${UNINSTALL_REG}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_REG}" "UninstallString" '$\"$INSTDIR\Uninstall.exe$\"'
  WriteRegDWORD HKCU "${UNINSTALL_REG}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_REG}" "NoRepair" 1
  Goto done
restore_previous:
  Rename "$INSTDIR\runtime-previous" "$INSTDIR\runtime"
install_failed:
  RMDir /r "$INSTDIR\runtime-new"
  IfSilent +2
  MessageBox MB_ICONSTOP "Setup could not replace the runtime. Close PeaksBrowser2 and try again."
  SetErrorLevel 3
  Abort
done:
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\PeaksBrowser2\PeaksBrowser2.lnk"
  RMDir "$SMPROGRAMS\PeaksBrowser2"
  DeleteRegKey HKCU "${UNINSTALL_REG}"
  DeleteRegKey HKCU "${INSTALL_REG}"
  Delete "$INSTDIR\peaksbrowser2.exe"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\THIRD-PARTY-NOTICES.txt"
  Delete "$INSTDIR\7-Zip-LICENSE.txt"
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\runtime"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd

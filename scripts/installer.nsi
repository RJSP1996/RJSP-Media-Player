; RJSP Media Player - Windows Desktop Installer Script (NSIS)
; Made by: (RJSP) Rodney Jan S. Parian

Unicode True
!include "MUI2.nsh"
!include "FileFunc.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "1.3.0"
!endif
!ifndef DISPLAY_VERSION
  !define DISPLAY_VERSION "1.3"
!endif

!define APP_NAME "RJSP Media Player"
!define APP_PUBLISHER "(RJSP) Rodney Jan S. Parian"
!define APP_EXE "RJSP Media Player.exe"
!define APP_PROGID "RJSPMediaPlayer.AssocFile"
!define CAPABILITIES_KEY "Software\RJSP Media Player\Capabilities"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJSPMediaPlayer"
!define LEGACY_UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\RJSPMedialPlayer"

Name "${APP_NAME} v${DISPLAY_VERSION}"
OutFile "..\release\v${DISPLAY_VERSION}\RJSP-Media-Player-Setup-v${DISPLAY_VERSION}-x64.exe"
InstallDir "$PROGRAMFILES64\RJSP Media Player"
InstallDirRegKey HKLM "${UNINSTALL_KEY}" "InstallLocation"
RequestExecutionLevel admin
SetCompressor /SOLID lzma
SetOverwrite on

VIProductVersion "${APP_VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 ${APP_PUBLISHER}"
VIAddVersionKey "FileDescription" "${APP_NAME} Windows Desktop Installer"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "ProductVersion" "${APP_VERSION}"

!define MUI_ABORTWARNING
!define MUI_ICON "..\build\icons\icon.ico"
!define MUI_UNICON "..\build\icons\icon.ico"
!define MUI_COMPONENTSPAGE_SMALLDESC
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Launch ${APP_NAME}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

!macro RegisterMediaExt EXT
  WriteRegStr HKLM "Software\Classes\${EXT}\OpenWithProgids" "${APP_PROGID}" ""
  WriteRegStr HKLM "${CAPABILITIES_KEY}\FileAssociations" "${EXT}" "${APP_PROGID}"
!macroend

!macro SetDefaultMediaExt EXT
  WriteRegStr HKLM "Software\Classes\${EXT}" "" "${APP_PROGID}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\${EXT}\OpenWithProgids" "${APP_PROGID}" ""
!macroend

!macro UnregisterMediaExt EXT
  ReadRegStr $0 HKLM "Software\Classes\${EXT}" ""
  StrCmp $0 "${APP_PROGID}" 0 +2
    DeleteRegValue HKLM "Software\Classes\${EXT}" ""
  DeleteRegValue HKLM "Software\Classes\${EXT}\OpenWithProgids" "${APP_PROGID}"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\${EXT}\OpenWithProgids" "${APP_PROGID}"
!macroend

Function .onInit
  SetRegView 64
  SetShellVarContext all

  UserInfo::GetAccountType
  Pop $0
  StrCmp $0 "Admin" +3 0
    MessageBox MB_ICONSTOP "Administrator privileges are required to install ${APP_NAME} into Program Files.$\r$\nPlease right-click the installer and choose 'Run as administrator'."
    Abort
FunctionEnd

Function un.onInit
  SetRegView 64
  SetShellVarContext all

  UserInfo::GetAccountType
  Pop $0
  StrCmp $0 "Admin" +3 0
    MessageBox MB_ICONSTOP "Administrator privileges are required to uninstall ${APP_NAME}."
    Abort
FunctionEnd

Section "RJSP Media Player (Required)" SecMain
  SectionIn RO
  SetRegView 64
  SetShellVarContext all
  SetOverwrite on

  ; Close any running instance cleanly before updating/copying files
  nsExec::Exec 'taskkill /F /IM "${APP_EXE}" /T'
  Pop $0
  Sleep 300

  SetOutPath "$INSTDIR"

  ; Copy complete self-contained Electron runtime, DLLs, FFmpeg, and packaged app
  File /r "..\build-staging\win-unpacked\*.*"

  ; Create uninstaller
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; Start Menu shortcuts (All Users)
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\Uninstall ${APP_NAME}.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\Uninstall.exe" 0

  ; Register in Windows Installed Applications (64-bit HKLM)
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayVersion" "${DISPLAY_VERSION}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKLM "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKLM "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "NoRepair" 1

  ; Clean up any older uninstall keys if present
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKLM "${LEGACY_UNINSTALL_KEY}"
  DeleteRegKey HKCU "${LEGACY_UNINSTALL_KEY}"

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKLM "${UNINSTALL_KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Desktop Shortcut" SecDesktop
  SetShellVarContext all
  CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
SectionEnd

Section "Register Video & Audio Formats" SecFileAssoc
  SetRegView 64
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}" "" "${APP_NAME} Media File"
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}\DefaultIcon" "" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}\shell\open" "FriendlyAppName" "${APP_NAME}"
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}\shell\open\command" "" '"$INSTDIR\${APP_EXE}" "%1"'

  WriteRegStr HKLM "${CAPABILITIES_KEY}" "ApplicationName" "${APP_NAME}"
  WriteRegStr HKLM "${CAPABILITIES_KEY}" "ApplicationDescription" "Universal video and audio desktop media player powered by FFmpeg."
  WriteRegStr HKLM "Software\RegisteredApplications" "${APP_NAME}" "${CAPABILITIES_KEY}"

  !insertmacro RegisterMediaExt ".mp4"
  !insertmacro RegisterMediaExt ".mkv"
  !insertmacro RegisterMediaExt ".webm"
  !insertmacro RegisterMediaExt ".mov"
  !insertmacro RegisterMediaExt ".avi"
  !insertmacro RegisterMediaExt ".flv"
  !insertmacro RegisterMediaExt ".wmv"
  !insertmacro RegisterMediaExt ".m4v"
  !insertmacro RegisterMediaExt ".ts"
  !insertmacro RegisterMediaExt ".mp3"
  !insertmacro RegisterMediaExt ".flac"
  !insertmacro RegisterMediaExt ".wav"
  !insertmacro RegisterMediaExt ".ogg"
  !insertmacro RegisterMediaExt ".m4a"
  !insertmacro RegisterMediaExt ".aac"
  !insertmacro RegisterMediaExt ".opus"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section "Set as Default Video & Audio Player" SecDefaultPlayer
  SetRegView 64
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}" "" "${APP_NAME} Media File"
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}\DefaultIcon" "" "$INSTDIR\${APP_EXE},0"
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}\shell\open" "FriendlyAppName" "${APP_NAME}"
  WriteRegStr HKLM "Software\Classes\${APP_PROGID}\shell\open\command" "" '"$INSTDIR\${APP_EXE}" "%1"'

  !insertmacro SetDefaultMediaExt ".mp4"
  !insertmacro SetDefaultMediaExt ".mkv"
  !insertmacro SetDefaultMediaExt ".webm"
  !insertmacro SetDefaultMediaExt ".mov"
  !insertmacro SetDefaultMediaExt ".avi"
  !insertmacro SetDefaultMediaExt ".flv"
  !insertmacro SetDefaultMediaExt ".wmv"
  !insertmacro SetDefaultMediaExt ".m4v"
  !insertmacro SetDefaultMediaExt ".ts"
  !insertmacro SetDefaultMediaExt ".mp3"
  !insertmacro SetDefaultMediaExt ".flac"
  !insertmacro SetDefaultMediaExt ".wav"
  !insertmacro SetDefaultMediaExt ".ogg"
  !insertmacro SetDefaultMediaExt ".m4a"
  !insertmacro SetDefaultMediaExt ".aac"
  !insertmacro SetDefaultMediaExt ".opus"

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} "Installs ${APP_NAME}, bundled FFmpeg/FFprobe codecs, and Start Menu shortcuts into C:\Program Files."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesktop} "Adds an ${APP_NAME} shortcut with its 3D icon to your Desktop."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecFileAssoc} "Registers MP4, MKV, WebM, MOV, AVI, MP3, FLAC, WAV, OGG, AAC, and other media formats in Windows 'Open with'."
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDefaultPlayer} "Sets ${APP_NAME} as your default program for opening video and audio files during setup."
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  SetRegView 64
  SetShellVarContext all

  nsExec::Exec 'taskkill /F /IM "${APP_EXE}" /T'
  Pop $0
  Sleep 300

  !insertmacro UnregisterMediaExt ".mp4"
  !insertmacro UnregisterMediaExt ".mkv"
  !insertmacro UnregisterMediaExt ".webm"
  !insertmacro UnregisterMediaExt ".mov"
  !insertmacro UnregisterMediaExt ".avi"
  !insertmacro UnregisterMediaExt ".flv"
  !insertmacro UnregisterMediaExt ".wmv"
  !insertmacro UnregisterMediaExt ".m4v"
  !insertmacro UnregisterMediaExt ".ts"
  !insertmacro UnregisterMediaExt ".mp3"
  !insertmacro UnregisterMediaExt ".flac"
  !insertmacro UnregisterMediaExt ".wav"
  !insertmacro UnregisterMediaExt ".ogg"
  !insertmacro UnregisterMediaExt ".m4a"
  !insertmacro UnregisterMediaExt ".aac"
  !insertmacro UnregisterMediaExt ".opus"

  DeleteRegKey HKLM "Software\Classes\${APP_PROGID}"
  DeleteRegKey HKLM "Software\RJSP Media Player"
  DeleteRegValue HKLM "Software\RegisteredApplications" "${APP_NAME}"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'

  Delete "$DESKTOP\${APP_NAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APP_NAME}"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKLM "${UNINSTALL_KEY}"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKLM "${LEGACY_UNINSTALL_KEY}"
  DeleteRegKey HKCU "${LEGACY_UNINSTALL_KEY}"
SectionEnd

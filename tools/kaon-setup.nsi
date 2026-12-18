; Installateur de Kaon (français, sans droits administrateur : installé pour l'utilisateur courant).
; Compilé par tools\release.ps1 : makensis /DSRC=<dossier Kaon> /DVER=<version> /DOUT=<setup.exe> /DICON=<ico>
; Une mise à jour = ce même installateur lancé par-dessus : les fichiers du programme sont remplacés,
; le profil (%APPDATA%\Mozilla\Kaon) n'est jamais touché.
Unicode true
!include "MUI2.nsh"

Name "Kaon"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Kaon"
InstallDirRegKey HKCU "Software\Kaon" "InstallDir"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Kaon ${VER}"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\kaon.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Lancer Kaon"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"

!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall\Kaon"

Section "Kaon"
  ; sécurité : Kaon va toujours dans un dossier « Kaon » (jamais directement dans Documents, C:\…)
  StrCpy $1 "$INSTDIR" "" -4
  StrCmp $1 "Kaon" +2
  StrCpy $INSTDIR "$INSTDIR\Kaon"
  ; jamais dans le dossier du profil (%APPDATA%\Mozilla\Kaon) ni du cache : le désinstalleur effacerait le profil
  StrLen $5 "$APPDATA\Mozilla"
  StrCpy $6 "$INSTDIR" $5
  StrCmp $6 "$APPDATA\Mozilla" bad_dir
  StrLen $5 "$LOCALAPPDATA\Mozilla"
  StrCpy $6 "$INSTDIR" $5
  StrCmp $6 "$LOCALAPPDATA\Mozilla" bad_dir 0
  Goto dir_fine
  bad_dir:
  MessageBox MB_ICONSTOP "Kaon ne peut pas être installé dans $INSTDIR : ce dossier est réservé au profil (favoris, historique). Choisissez un autre dossier." /SD IDOK
  Abort
  dir_fine:
  ; dossier déjà rempli par autre chose que Kaon : refusé (le désinstalleur effacera tout le dossier)
  IfFileExists "$INSTDIR\Desinstaller Kaon.exe" ok_dir
  FindFirst $3 $4 "$INSTDIR\*.*"
  next_file:
  StrCmp $4 "" empty_dir
  StrCmp $4 "." skip_file
  StrCmp $4 ".." skip_file
  FindClose $3
  MessageBox MB_ICONSTOP "Le dossier $INSTDIR contient déjà d'autres fichiers. Choisissez un dossier vide pour installer Kaon." /SD IDOK
  Abort
  skip_file:
  FindNext $3 $4
  Goto next_file
  empty_dir:
  FindClose $3
  ok_dir:
  ; Kaon encore ouvert (ou en train de se fermer après une mise à jour) : on attend jusqu'à 15 s avant de demander
  StrCpy $2 0
  check:
  IfFileExists "$INSTDIR\kaon.exe" 0 go
  ClearErrors
  FileOpen $0 "$INSTDIR\kaon.exe" a
  IfErrors 0 unlocked
  IntOp $2 $2 + 1
  IntCmp $2 15 0 0 ask
  Sleep 1000
  Goto check
  ask:
  StrCpy $2 0
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Kaon est ouvert. Fermez-le puis cliquez sur Réessayer." /SD IDCANCEL IDRETRY check
  Abort
  unlocked:
  FileClose $0
  go:
  ; anciens fichiers retirés seulement si c'est bien une installation de Kaon (une mise à jour ne laisse rien de périmé)
  IfFileExists "$INSTDIR\Desinstaller Kaon.exe" 0 +2
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${SRC}\*.*"
  WriteUninstaller "$INSTDIR\Desinstaller Kaon.exe"
  CreateShortcut "$DESKTOP\Kaon.lnk" "$INSTDIR\kaon.exe"
  CreateShortcut "$SMPROGRAMS\Kaon.lnk" "$INSTDIR\kaon.exe"
  WriteRegStr HKCU "Software\Kaon" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINST}" "DisplayName" "Kaon"
  WriteRegStr HKCU "${UNINST}" "DisplayVersion" "${VER}"
  WriteRegStr HKCU "${UNINST}" "Publisher" "Kaon"
  WriteRegStr HKCU "${UNINST}" "DisplayIcon" "$INSTDIR\kaon.exe"
  WriteRegStr HKCU "${UNINST}" "UninstallString" '"$INSTDIR\Desinstaller Kaon.exe"'
  WriteRegDWORD HKCU "${UNINST}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINST}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  ; le programme seulement : le profil (favoris, historique…) reste dans %APPDATA%\Mozilla\Kaon
  Delete "$DESKTOP\Kaon.lnk"
  Delete "$SMPROGRAMS\Kaon.lnk"
  ; Kaon ouvert : on n'efface rien (une désinstallation à moitié faite casserait l'installation)
  IfFileExists "$INSTDIR\kaon.exe" 0 +7
  ClearErrors
  FileOpen $0 "$INSTDIR\kaon.exe" a
  IfErrors 0 +3
  MessageBox MB_ICONSTOP "Kaon est ouvert. Fermez-le puis relancez la désinstallation." /SD IDOK
  Abort
  FileClose $0
  ; seulement un dossier qui contient bien Kaon, et jamais le dossier du profil
  StrLen $5 "$APPDATA\Mozilla"
  StrCpy $6 "$INSTDIR" $5
  StrCmp $6 "$APPDATA\Mozilla" skip_rm
  StrLen $5 "$LOCALAPPDATA\Mozilla"
  StrCpy $6 "$INSTDIR" $5
  StrCmp $6 "$LOCALAPPDATA\Mozilla" skip_rm
  IfFileExists "$INSTDIR\kaon.exe" 0 +2
  RMDir /r "$INSTDIR"
  skip_rm:
  DeleteRegKey HKCU "${UNINST}"
  DeleteRegKey HKCU "Software\Kaon"
SectionEnd

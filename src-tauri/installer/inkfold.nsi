; InkFold | per-user installer and maintenance wizard, MIT.
; The Tauri bundler supplies the executable, resources and standard shortcut helpers.
Target {{installer_target}}
Unicode true
ManifestDPIAware true
ManifestDPIAwareness PerMonitorV2
RequestExecutionLevel user
SetCompressor /SOLID lzma
!include MUI2.nsh
!include FileFunc.nsh
!include LogicLib.nsh
!include x64.nsh
!include nsDialogs.nsh
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"
!include "shell.nsh"
!define SRC "{{tauri_dir}}"
!define VER "{{version}}"
!define VENDOR "{{manufacturer}}"
!define TOOL "${SRC}\target\setup-tools\release\inkfold-maintenance.exe"
!define BUNDLEID "{{bundle_id}}"
!define APPFILE "inkfold.exe"
!define MUI_ICON "${SRC}\icons\icon.ico"
!define MUI_UNICON "${SRC}\icons\icon.ico"

; A test build has fixed private directories, no real shell registration,
; and its own registry namespace. These switches don't exist in release builds.
!ifdef INKFOLD_FIXTURE
  !define BASE "Software\InkFoldSetupChecks\${INKFOLD_TEST_ID}"
  !define APPS "${BASE}\Uninstall\InkFold"
  !define CLASSES "${BASE}\Classes"
  !define COMPANY "${BASE}\Publisher"
  !define REG_SCOPE "${INKFOLD_TEST_ID}"
  !define TEST_MUTEX "InkFold.Test.${INKFOLD_TEST_ID}"
  !define MAIN_SOURCE "${INKFOLD_FIXTURE}\input\inkfold.exe"
  OutFile "${INKFOLD_FIXTURE}\check.exe"
  !define DEFAULT_LOCATION "${INKFOLD_FIXTURE}\default"
!else
  !define APPS "Software\Microsoft\Windows\CurrentVersion\Uninstall\InkFold"
  !define CLASSES "Software\Classes"
  !define COMPANY "Software\${VENDOR}"
  !define REG_SCOPE "current-user"
  !define TEST_MUTEX "InkFold.Setup.39A0FC38"
  !define MAIN_SOURCE "{{main_binary_path}}"
  OutFile "{{out_file}}"
  !define DEFAULT_LOCATION "$LOCALAPPDATA\InkFold"
!endif
InstallDir "InkFold-choose-folder"
!define PRODUCT "${COMPANY}\InkFold"
Name "InkFold ${VER}"
BrandingText "InkFold  ·  ${VER}   x64"
VIProductVersion "{{version_with_build}}"
VIAddVersionKey "ProductName" "InkFold"
VIAddVersionKey "CompanyName" "${VENDOR}"
VIAddVersionKey "FileDescription" "InkFold Setup"
VIAddVersionKey "InternalName" "InkFold.Setup.${VER}.LocalMaintenance"
VIAddVersionKey "LegalCopyright" "Copyright 2026 InkFold contributors"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "ProductVersion" "${VER}"
ShowInstDetails nevershow
ShowUninstDetails nevershow
Var Previous
Var OldVersion
Var Mode
Var LocalData
Var RoamingData
Var DesktopLink
Var MenuLink
Var WantMenu
Var WantDesktop
Var Dialog
Var AppRadio
Var KeepRadio
Var PurgeRadio
Var PurgeCheck
Var DesktopCheck
Var MenuCheck
Var LaunchCheck
Var DisposeCheck
Var FinishEvent
Var FinishPID
Var ErrCode
Var ErrText
Var Mutex
Var IntegrationError
Var HasData
Var ToolArg
Var ActionTarget
Var LinkPath

!define MUI_PAGE_CUSTOMFUNCTION_PRE WelcomePre
!define MUI_WELCOMEPAGE_TEXT "$(ink_intro)"
!insertmacro MUI_PAGE_WELCOME
Page custom Maintenance MaintenanceLeave
!define MUI_PAGE_CUSTOMFUNCTION_PRE DirectoryPre
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DirectoryLeave
!define MUI_PAGE_HEADER_TEXT "$(ink_pick)"
!define MUI_DIRECTORYPAGE_TEXT_TOP "$(ink_choose)"
!insertmacro MUI_PAGE_DIRECTORY
Page custom Review ReviewLeave
!define MUI_PAGE_CUSTOMFUNCTION_SHOW InstallProgress
!insertmacro MUI_PAGE_INSTFILES
Page custom Complete CompleteLeave
UninstPage custom un.Review un.ReviewLeave
!insertmacro MUI_UNPAGE_INSTFILES
UninstPage custom un.Complete
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"
!include "${SRC}\installer\languages.nsh"

!macro MessageForCode
  StrCpy $ErrText "$(ink_error20)"
  !insertmacro MatchError 10
  !insertmacro MatchError 11
  !insertmacro MatchError 12
  !insertmacro MatchError 13
  !insertmacro MatchError 14
  !insertmacro MatchError 15
  !insertmacro MatchError 16
  !insertmacro MatchError 17
  !insertmacro MatchError 18
  !insertmacro MatchError 19
  !insertmacro MatchError 21
  !insertmacro MatchError 22
  !insertmacro MatchError 23
  DetailPrint "$ErrText ($ErrCode)"
  MessageBox MB_ICONSTOP|MB_OK "$ErrText" /SD IDOK
  SetErrorLevel $ErrCode
!macroend
!macro MatchError code
  ${If} $ErrCode == ${code}
    StrCpy $ErrText "$(ink_error${code})"
  ${EndIf}
!macroend
!macro Fail code
  StrCpy $ErrCode "${code}"
  !insertmacro MessageForCode
  Abort "$ErrText"
!macroend
!macro Init
  ${IfNot} ${RunningX64}
    !insertmacro Fail 21
  ${EndIf}
  SetShellVarContext current
  SetRegView 64
  System::Call 'kernel32::CreateMutexW(p 0,i 0,w "Local\${TEST_MUTEX}")p.r0?e'
  Pop $1
  StrCpy $Mutex $0
  ${If} $1 == 183
    !insertmacro Fail 19
  ${EndIf}
  !ifdef INKFOLD_FIXTURE
    StrCpy $DesktopLink "${INKFOLD_FIXTURE}\Desktop\InkFold.lnk"
    StrCpy $MenuLink "${INKFOLD_FIXTURE}\Start\InkFold.lnk"
    StrCpy $LocalData "${INKFOLD_FIXTURE}\Local"
    StrCpy $RoamingData "${INKFOLD_FIXTURE}\Roaming"
  !else
    StrCpy $DesktopLink "$DESKTOP\InkFold.lnk"
    StrCpy $MenuLink "$SMPROGRAMS\InkFold.lnk"
    StrCpy $LocalData "$LOCALAPPDATA"
    StrCpy $RoamingData "$APPDATA"
  !endif
  StrCpy $HasData 0
  IfFileExists "$LocalData\org.inkfold.editor\EBWebView\*.*" 0 +2
    StrCpy $HasData 1
  IfFileExists "$LocalData\org.inkfold.editor\session*.json" 0 +2
    StrCpy $HasData 1
  IfFileExists "$RoamingData\org.inkfold.editor\EBWebView\*.*" 0 +2
    StrCpy $HasData 1
  IfFileExists "$RoamingData\org.inkfold.editor\session*.json" 0 +2
    StrCpy $HasData 1
  ; Only accept a matching per-user registration, never run its command string.
  StrCpy $Previous "-"
  ReadRegStr $0 HKCU "${APPS}" "UninstallString"
  ${If} $0 != ""
    ReadRegStr $1 HKCU "${APPS}" "Publisher"
    ReadRegStr $2 HKCU "${APPS}" "MainBinaryName"
    ReadRegStr $3 HKCU "${PRODUCT}" ""
    ReadRegStr $OldVersion HKCU "${APPS}" "DisplayVersion"
    ${If} $1 != "${VENDOR}"
    ${OrIf} $2 != "${APPFILE}"
    ${OrIf} $3 == ""
    ${OrIf} $0 != '$\"$3\uninstall.exe$\"'
      !insertmacro Fail 13
    ${EndIf}
    StrCpy $Previous $3
  ${EndIf}
  StrCpy $WantDesktop 1
  StrCpy $WantMenu 0
  StrCpy $IntegrationError 0
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "/oname=care.exe" "${TOOL}"
!macroend

Function .onInit
  !insertmacro Init
  StrCpy $Mode "install"
  ${If} $INSTDIR == "InkFold-choose-folder"
    ${If} $Previous == "-"
      StrCpy $INSTDIR "${DEFAULT_LOCATION}"
    ${Else}
      StrCpy $INSTDIR $Previous
    ${EndIf}
  ${EndIf}
  ${If} $Previous != "-"
    !insertmacro IsShortcutTarget "$DesktopLink" "$Previous\${APPFILE}"
    Pop $WantDesktop
    ReadRegStr $0 HKCU "${CLASSES}\Directory\shell\InkFold.Open" "Icon"
    ${If} $0 == '$\"$Previous\${APPFILE}$\",0'
      StrCpy $WantMenu 1
    ${EndIf}
  ${EndIf}
  !ifdef INKFOLD_FIXTURE
    ${GetParameters} $0
    ${GetOptions} $0 "/TEST=" $1
    ${If} $1 == "remove"
    ${OrIf} $1 == "purge"
    ${OrIf} $1 == "residual"
      StrCpy $Mode $1
    ${ElseIf} $1 == "full"
      StrCpy $WantDesktop 1
      StrCpy $WantMenu 1
    ${ElseIf} $1 == "purge-package"
      StrCpy $Mode "purge"
      StrCpy $DisposeCheck "fixture"
    ${EndIf}
  !endif
FunctionEnd

Function un.onInit
  ; Standard NSIS uninstallers relocate to the temporary directory and
  ; clean up their own working files on exit. This separate final step
  ; receives only the ID of a live setup with an outstanding consent event.
  ${If} ${Silent}
    ${GetParameters} $0
    ${GetOptions} $0 "/FINISH-SETUP=" $FinishPID
    ${If} $FinishPID != ""
      IntOp $0 $FinishPID + 0
      ${If} $0 != $FinishPID
        Quit
      ${EndIf}
      InitPluginsDir
      SetOutPath "$PLUGINSDIR"
      File "/oname=care.exe" "${TOOL}"
      ExecWait '"$PLUGINSDIR\care.exe" finish-setup $0' $ErrCode
      ${If} $ErrCode == 24
        MessageBox MB_ICONEXCLAMATION|MB_OK "$(ink_error24)"
      ${EndIf}
      Quit
    ${EndIf}
  ${EndIf}
  !insertmacro Init
  ${If} $Previous == "-"
  ${OrIf} $INSTDIR != $Previous
    !insertmacro Fail 13
  ${EndIf}
  StrCpy $Mode "remove"
FunctionEnd

Function WelcomePre
  ${If} $Previous != "-"
  ${OrIf} $HasData == 1
    Abort
  ${EndIf}
FunctionEnd
Function Maintenance
  ${If} $Previous == "-"
  ${AndIf} $HasData != 1
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "$(ink_maint)" "$(ink_subtitle)"
  nsDialogs::Create 1018
  Pop $Dialog
  StrCpy $KeepRadio 0
  ${If} $Previous != "-"
    ${NSD_CreateLabel} 0 0 100% 29u "$(ink_installed)"
    Pop $0
    ${NSD_CreateRadioButton} 0 33u 100% 15u "$(ink_update)"
    Pop $AppRadio
    ${NSD_CreateRadioButton} 0 56u 100% 15u "$(ink_kept)"
    Pop $KeepRadio
    ${NSD_CreateRadioButton} 0 79u 100% 15u "$(ink_all)"
    Pop $PurgeRadio
  ${Else}
    ${NSD_CreateLabel} 0 0 100% 29u "$(ink_residue)"
    Pop $0
    ${NSD_CreateRadioButton} 0 33u 100% 15u "$(ink_install)"
    Pop $AppRadio
    ${NSD_CreateRadioButton} 0 56u 100% 15u "$(ink_residual)"
    Pop $PurgeRadio
  ${EndIf}
  ${NSD_CreateLabel} 0 108u 100% 36u "$(ink_explain)"
  Pop $0
  ${If} $Mode == "install"
    ${NSD_Check} $AppRadio
  ${ElseIf} $Mode == "remove"
    ${NSD_Check} $KeepRadio
  ${Else}
    ${NSD_Check} $PurgeRadio
  ${EndIf}
  nsDialogs::Show
FunctionEnd
Function MaintenanceLeave
  ${NSD_GetState} $AppRadio $0
  ${NSD_GetState} $PurgeRadio $1
  ${If} $0 == ${BST_CHECKED}
    StrCpy $Mode "install"
  ${ElseIf} $Previous == "-"
    StrCpy $Mode "residual"
  ${ElseIf} $1 == ${BST_CHECKED}
    StrCpy $Mode "purge"
  ${Else}
    StrCpy $Mode "remove"
  ${EndIf}
FunctionEnd

!macro Care op target
  StrCpy $ToolArg "${op}"
  StrCpy $ActionTarget "${target}"
  ClearErrors
  ExecWait '"$PLUGINSDIR\care.exe" "$ToolArg" "$ActionTarget" "$Previous" "$LocalData" "$RoamingData" "${REG_SCOPE}" "$WantMenu"' $ErrCode
  ${If} ${Errors}
    !insertmacro Fail 20
  ${EndIf}
  ${If} $ErrCode != 0
    !insertmacro MessageForCode
    Abort "$ErrText"
  ${EndIf}
  SetErrorLevel 0
!macroend

Function InstallProgress
  ${If} $Mode == "residual"
    !insertmacro MUI_HEADER_TEXT "$(ink_residual)" "$(ink_wait)"
  ${ElseIf} $Mode != "install"
    !insertmacro MUI_HEADER_TEXT "$(ink_uninstall)" "$(ink_wait)"
  ${EndIf}
FunctionEnd

Function DirectoryPre
  ${If} $Mode != "install"
    Abort
  ${EndIf}
FunctionEnd
Function DirectoryLeave
  !insertmacro Care "check" "$INSTDIR"
FunctionEnd


!macro BuildReview prefix
Function ${prefix}Review
  nsDialogs::Create 1018
  Pop $Dialog
  GetDlgItem $1 $HWNDPARENT 1
  ${If} $Mode == "install"
    !insertmacro MUI_HEADER_TEXT "$(ink_options)" "$(ink_pick)"
    ${NSD_SetText} $1 "$(ink_install)"
    ${NSD_CreateLabel} 0 0 100% 34u "$(ink_where)"
    Pop $0
    ${NSD_CreateCheckbox} 0 40u 100% 16u "$(ink_desktop)"
    Pop $DesktopCheck
    ${NSD_SetState} $DesktopCheck $WantDesktop
    ${NSD_CreateCheckbox} 0 65u 100% 20u "$(ink_explorer)"
    Pop $MenuCheck
    ${NSD_SetState} $MenuCheck $WantMenu
    ${NSD_CreateLabel} 0 100u 100% 40u "$(ink_shortcut)"
    Pop $0
  ${Else}
    !insertmacro MUI_HEADER_TEXT "$(ink_uninstall)" "$(ink_subtitle)"
    ${If} $Mode == "residual"
      !insertmacro MUI_HEADER_TEXT "$(ink_residual)" "$(ink_subtitle)"
      ${NSD_SetText} $1 "$(ink_residual)"
      ${NSD_CreateLabel} 0 0 100% 28u "$(ink_residue)"
      Pop $0
    ${Else}
      ${NSD_SetText} $1 "$(ink_uninstall)"
      ${NSD_CreateLabel} 0 0 100% 34u "$(ink_unintro)$\r$\n$Previous"
      Pop $0
    ${EndIf}
    ${NSD_CreateCheckbox} 0 40u 100% 23u "$(ink_deleteData)"
    Pop $PurgeCheck
    ${If} $Mode != "remove"
      ${NSD_Check} $PurgeCheck
    ${EndIf}
    ${If} $Mode == "residual"
      EnableWindow $PurgeCheck 0
    ${EndIf}
    ${NSD_CreateLabel} 0 70u 100% 28u "$(ink_warning)"
    Pop $0
    ${NSD_CreateLabel} 0 104u 100% 36u "$(ink_explain)"
    Pop $0
  ${EndIf}
  nsDialogs::Show
FunctionEnd
Function ${prefix}ReviewLeave
  ${If} $Mode == "install"
    ${NSD_GetState} $DesktopCheck $WantDesktop
    ${NSD_GetState} $MenuCheck $WantMenu
  ${Else}
    ${NSD_GetState} $PurgeCheck $0
    ${If} $0 == ${BST_CHECKED}
      MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "$(ink_sure)" IDYES confirmed
      Abort
      confirmed:
      ${If} $Previous == "-"
        StrCpy $Mode "residual"
      ${Else}
        StrCpy $Mode "purge"
      ${EndIf}
    ${Else}
      StrCpy $Mode "remove"
    ${EndIf}
  ${EndIf}
FunctionEnd

Function ${prefix}Complete
  nsDialogs::Create 1018
  Pop $Dialog
  ${If} $Mode == "install"
    !insertmacro MUI_HEADER_TEXT "$(ink_done)" "InkFold ${VER}"
    ${NSD_CreateLabel} 0 0 100% 30u "$(ink_where)"
    Pop $0
    ${NSD_CreateCheckbox} 0 38u 100% 16u "$(ink_launch)"
    Pop $LaunchCheck
    ${NSD_Check} $LaunchCheck
  ${Else}
    !insertmacro MUI_HEADER_TEXT "$(ink_removed)" "InkFold ${VER}"
    ${If} $Mode == "residual"
      !insertmacro MUI_HEADER_TEXT "$(ink_cleaned)" "InkFold ${VER}"
      ${NSD_CreateLabel} 0 0 100% 34u "$(ink_cleaned)"
    ${ElseIf} $Mode == "remove"
      ${NSD_CreateLabel} 0 0 100% 34u "$(ink_retained)"
    ${Else}
      ${NSD_CreateLabel} 0 0 100% 34u "$(ink_cleared)"
    ${EndIf}
    Pop $0
  ${EndIf}
  !if "${prefix}" == ""
    ${If} $Mode == "purge"
    ${OrIf} $Mode == "residual"
      ${NSD_CreateCheckbox} 0 33u 100% 21u "$(ink_dispose)"
      Pop $DisposeCheck
      ${NSD_Uncheck} $DisposeCheck
    ${EndIf}
  !endif
  ${If} $Previous != "-"
  ${AndIf} $Previous != $INSTDIR
  ${OrIf} $Mode == "remove"
  ${OrIf} $Mode == "purge"
    ${If} ${FileExists} "$Previous\*.*"
      ${NSD_CreateLabel} 0 60u 100% 42u "$(ink_oldFiles)"
      Pop $0
    ${EndIf}
  ${EndIf}
  ${If} $IntegrationError != 0
    ${NSD_CreateLabel} 0 105u 100% 32u "$(ink_error22)"
    Pop $0
  ${EndIf}
  nsDialogs::Show
FunctionEnd
!macroend
!insertmacro BuildReview ""
!insertmacro BuildReview "un."

; Called only after an explicit opt-in on successful removal. The ordinary
; installer and the Windows uninstaller never remove downloads by default.
Function FinishDownload
  System::Call 'kernel32::GetCurrentProcessId()i.r0'
  StrCpy $FinishPID $0
  System::Call 'kernel32::CreateEventW(p 0,i 1,i 0,w "Local\InkFold.Setup.Consent.$FinishPID")p.r1?e'
  Pop $2
  StrCpy $FinishEvent $1
  ${If} $1 P<> 0
  ${AndIf} $2 != 183
    ClearErrors
    WriteUninstaller "$PLUGINSDIR\finish.exe"
    Exec '"$PLUGINSDIR\finish.exe" /S /FINISH-SETUP=$FinishPID'
    ${IfNot} ${Errors}
      System::Call 'kernel32::WaitForSingleObject(p $FinishEvent,i 10000)i.r0'
      System::Call 'kernel32::CloseHandle(p $FinishEvent)'
      ${If} $0 == 0
        Return
      ${EndIf}
    ${EndIf}
  ${EndIf}
  MessageBox MB_ICONEXCLAMATION|MB_OK "$(ink_error24)" /SD IDOK
  SetErrorLevel 24
FunctionEnd
Function CompleteLeave
  ${If} $Mode == "install"
    ${NSD_GetState} $LaunchCheck $0
    ${If} $0 == ${BST_CHECKED}
      SetOutPath "$INSTDIR"
      Exec '"$INSTDIR\${APPFILE}"'
    ${EndIf}
  ${ElseIf} $DisposeCheck != ""
    ${NSD_GetState} $DisposeCheck $0
    ${If} $0 == ${BST_CHECKED}
      MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "$(ink_deletePackage)" IDNO keep
      Call FinishDownload
      keep:
    ${EndIf}
  ${EndIf}
FunctionEnd

; The Rust helper commits per-user registry changes together with the file swap.
!macro LinkImpl prefix
Function ${prefix}CleanLink
  ${If} $Previous == "-"
    Return
  ${EndIf}
  !insertmacro IsShortcutTarget "$LinkPath" "$Previous\${APPFILE}"
  Pop $4
  ${If} $4 == 1
    !ifndef INKFOLD_FIXTURE
      ${If} $Mode != "install"
        !insertmacro UnpinShortcut "$LinkPath"
      ${EndIf}
    !endif
    ClearErrors
    Delete "$LinkPath"
    ${If} ${Errors}
      StrCpy $IntegrationError 1
    ${EndIf}
  ${EndIf}
FunctionEnd
!macroend
!insertmacro LinkImpl ""
!insertmacro LinkImpl "un."
!macro NotifyShell
  !ifndef INKFOLD_FIXTURE
    System::Call 'shell32::SHChangeNotify(i 0x8000000,i 0,p 0,p 0)'
  !endif
!macroend

!macro OldLinks prefix
  StrCpy $LinkPath $MenuLink
  Call ${prefix}CleanLink
  StrCpy $LinkPath $DesktopLink
  Call ${prefix}CleanLink
!macroend
!macro MakeLink link
  ${If} ${FileExists} "${link}"
    StrCpy $IntegrationError 1
  ${Else}
    ClearErrors
    CreateShortcut "${link}" "$INSTDIR\${APPFILE}"
    ${If} ${Errors}
      StrCpy $IntegrationError 1
    ${Else}
      !ifndef INKFOLD_FIXTURE
        !insertmacro SetLnkAppUserModelId "${link}"
      !endif
    ${EndIf}
  ${EndIf}
!macroend
!macro Remove prefix
  ${If} $Previous == "-"
    !insertmacro Fail 13
  ${EndIf}
  !insertmacro Care "$Mode" "$Previous"
  !insertmacro NotifyShell
  !insertmacro OldLinks "${prefix}"
  !ifndef INKFOLD_FIXTURE
    !insertmacro DeleteAppUserModelId
  !endif
!macroend
Section
  ${If} $Mode == "install"
    DetailPrint "$(ink_install)"
    InitPluginsDir
    SetOutPath "$PLUGINSDIR\payload"
    File "/oname=inkfold.exe" "${MAIN_SOURCE}"
    ; Keep this in sync with the allowlist in maintenance.rs.
    CreateDirectory "$PLUGINSDIR\payload\examples"
    {{#each resources}}
    File /a "/oname={{this.[1]}}" "{{no-escape @key}}"
    {{/each}}
    WriteUninstaller "$PLUGINSDIR\payload\uninstall.exe"
    SetOutPath "$PLUGINSDIR"
    !insertmacro Care "install" "$INSTDIR"
    !insertmacro NotifyShell
    !insertmacro OldLinks ""
    SetOutPath "$INSTDIR"
    !insertmacro MakeLink "$MenuLink"
    ${If} $WantDesktop == 1
      !insertmacro MakeLink "$DesktopLink"
    ${EndIf}
  ${ElseIf} $Mode == "residual"
    !insertmacro Care "residual" "-"
  ${Else}
    !insertmacro Remove ""
  ${EndIf}
  SetErrorLevel $IntegrationError
  !ifdef INKFOLD_FIXTURE
    ${If} $DisposeCheck == "fixture"
      Call FinishDownload
    ${EndIf}
  !endif
SectionEnd

Section "Uninstall"
  !insertmacro Remove "un."
  SetErrorLevel $IntegrationError
SectionEnd


; Focus installer additions (electron-builder nsis.include):
; - always "only for me" (no all-users page), into %LOCALAPPDATA%\Programs\Focus;
; - own page "Branch work copies folder" (default D:\FocusWork, without a D: drive %LOCALAPPDATA%\Focus\work),
;   the choice goes to HKCU\Software\Focus\WorkDir (the app reads it unless Settings say otherwise).
; - the uninstaller deletes the voice models (hundreds of megabytes); the settings and tabs stay.
; Silent updates (/S) show no pages and leave the value as it is; an update started with --window=<file> shows one small
; window, which Focus has drawn (updateWindow.nsh).

!include "${PROJECT_DIR}\installer\updateWindow.nsh"

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!ifndef BUILD_UNINSTALLER
Var FocusWorkDir
Var FocusWorkField
Var FocusHelpField

!macro customHeader
  !insertmacro focusWindowFunctions
!macroend

!macro preInit
  !insertmacro focusWindowBarMover
!macroend

!macro customInit
  !insertmacro focusWindowStart
!macroend

; right after the old version is gone
!macro customUnInstallCheck
  ${if} ${Errors}
    DetailPrint `Uninstall was not successful. Not able to launch uninstaller!`
  ${elseif} $R0 != 0
    ${if} $FocusWindow == ""
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0"
    ${elseif} ${FileExists} "$appExe"
      ${StdUtils.ExecShellAsUser} $0 "$appExe" "open" "--update-failed" ; the old one goes on
    ${endif}
    DetailPrint `Uninstall was not successful. Uninstaller error code: $R0.`
    SetErrorLevel 2
    Quit
  ${endif}
  !insertmacro focusWindowStep 1 15000
!macroend

!macro customPageAfterChangeDir
  Page custom FocusWorkPagePre FocusWorkPageLeave
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW FocusWindowShow

  Function FocusWorkPagePre
    ${if} ${isUpdated}
      Abort
    ${endif}
    ${if} $FocusWorkDir == ""
      ReadRegStr $FocusWorkDir HKCU "Software\Focus" "WorkDir"
    ${endif}
    ${if} $FocusWorkDir == ""
      ${if} ${FileExists} "D:\*.*"
        StrCpy $FocusWorkDir "D:\FocusWork"
      ${else}
        StrCpy $FocusWorkDir "$LOCALAPPDATA\Focus\work"
      ${endif}
    ${endif}
    ${if} $LANGUAGE == 1049
      !insertmacro MUI_HEADER_TEXT "Папка рабочих копий веток" "Где Focus будет держать копии веток"
      StrCpy $1 "Здесь Focus держит тонкие копии веток; папку можно сменить в настройках."
      StrCpy $2 "Обзор…"
      StrCpy $3 "Справка для ИИ:"
      StrCpy $4 "Прочитай https://focusstudio.dev/llms.txt и помоги мне установить Focus"
      StrCpy $5 "Копировать"
    ${else}
      !insertmacro MUI_HEADER_TEXT "Branch work copies folder" "Where Focus keeps copies of branches"
      StrCpy $1 "Focus keeps thin copies of branches here; you can change the folder in Settings."
      StrCpy $2 "Browse…"
      StrCpy $3 "Guide for your AI:"
      StrCpy $4 "Read https://focusstudio.dev/llms.txt and help me install Focus"
      StrCpy $5 "Copy"
    ${endif}
    nsDialogs::Create 1018
    Pop $0
    ${if} $0 == error
      Abort
    ${endif}
    ${NSD_CreateLabel} 0 0 100% 24u $1
    Pop $0
    ${NSD_CreateDirRequest} 0 30u 74% 13u $FocusWorkDir
    Pop $FocusWorkField
    ${NSD_CreateBrowseButton} 76% 29u 24% 15u $2
    Pop $0
    ${NSD_OnClick} $0 FocusWorkBrowse
    ${NSD_CreateLabel} 0 80u 100% 12u $3
    Pop $0
    ${NSD_CreateText} 0 94u 74% 13u $4
    Pop $FocusHelpField
    SendMessage $FocusHelpField ${EM_SETREADONLY} 1 0
    ${NSD_CreateButton} 76% 93u 24% 15u $5
    Pop $0
    ${NSD_OnClick} $0 FocusHelpCopy
    nsDialogs::Show
  FunctionEnd

  ; the line for the person's AI: selected and copied
  Function FocusHelpCopy
    Pop $0
    SendMessage $FocusHelpField ${EM_SETSEL} 0 -1
    SendMessage $FocusHelpField ${WM_COPY} 0 0
    ${NSD_SetFocus} $FocusHelpField
  FunctionEnd

  Function FocusWorkBrowse
    ${NSD_GetText} $FocusWorkField $0
    nsDialogs::SelectFolderDialog "" $0
    Pop $0
    ${if} $0 != error
      ${NSD_SetText} $FocusWorkField $0
    ${endif}
  FunctionEnd

  Function FocusWorkPageLeave
    ${NSD_GetText} $FocusWorkField $FocusWorkDir
    ${if} $FocusWorkDir == ""
      Abort
    ${endif}
  FunctionEnd
!macroend

!macro customInstall
  ${ifNot} ${isUpdated}
  ${andIf} $FocusWorkDir != ""
    WriteRegStr HKCU "Software\Focus" "WorkDir" $FocusWorkDir
  ${endif}
  ${if} $FocusWindow != "" ; the new Focus starts; the window stays until Focus shows its own and deletes the file
    !insertmacro focusWindowStep 2 100000
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "--updated"
    ${for} $1 1 80
      Sleep 100
      ${ifNot} ${FileExists} "$FocusWindow"
        ${exitFor}
      ${endif}
    ${next}
    SetErrorLevel 0
    Quit
  ${endif}
!macroend
!endif

!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$APPDATA\${PRODUCT_NAME}\voice" ; the data folder has the program's name
  ${endif}
!macroend

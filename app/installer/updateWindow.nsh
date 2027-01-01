; The small window of an update (assisted installer started by Focus with --updated --window=<file>): Focus has drawn it
; beforehand - a picture of the whole window with what's new in it - and put its place on the screen and the place of the
; progress bar beside it. The installer shows the picture instead of its own pages and moves the bar: Focus itself cannot,
; its program folder is being replaced. Without --window everything is as electron-builder has it.
; The bar moves all the time, though only the unpacking has a measure: the installer stands still while the old version is
; removed and the files take their place. So a second copy of the installer without a window moves the bar
; (focusWindowBarMover): to 15 % while the old version goes, to 80 % by the measure, then slowly to the end.

; Focus has closed itself for the update. Nobody holds its folder when its exe can be written to: then the usual search for
; running copies (several starts of PowerShell, seconds) is not needed. The uninstaller, which the installer runs, looks so too.
!include "getProcessInfo.nsh"
Var pid
!macro customCheckAppRunning
  StrCpy $R9 "0"
  !ifndef BUILD_UNINSTALLER
    !insertmacro focusWindowBegins
  !endif
  ${if} ${isUpdated}
  ${andIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${for} $R8 1 10
      System::Call 'kernel32::CreateFile(t "$INSTDIR\${APP_EXECUTABLE_FILENAME}", i 0x40000000, i 0, p 0, i 3, i 0, p 0) p .R7'
      ${if} $R7 P<> -1
        System::Call 'kernel32::CloseHandle(p R7)'
        StrCpy $R9 "1"
        ${exitFor}
      ${endif}
      Sleep 200
    ${next}
  ${endif}
  ${if} $R9 != "1"
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro _CHECK_APP_RUNNING
  ${endif}
!macroend

!ifndef BUILD_UNINSTALLER
!define MUI_CUSTOMFUNCTION_GUIINIT FocusWindowInit
Var FocusWindow ; the file; "" = the usual pages
Var FocusPage
Var FocusBar ; 0 - 100000
Var FocusUnpack ; the unpacking's measure, hidden

!macro focusWindowSize WINDOW X Y W H
  System::Call 'user32::SetWindowPos(p ${WINDOW}, p 0, i ${X}, i ${Y}, i ${W}, i ${H}, i 0x34)' ; no z-order, no activation, a new frame
!macroend

!macro focusWindowFunctions
  Function FocusWindowInit
    ${if} $FocusWindow == ""
      Return
    ${endif}
    ReadINIStr $0 $FocusWindow window x
    ReadINIStr $1 $FocusWindow window y
    ReadINIStr $2 $FocusWindow window w
    ReadINIStr $3 $FocusWindow window h
    System::Call 'user32::SetWindowLong(p $HWNDPARENT, i -16, i 0x82000000)' ; WS_POPUP | WS_CLIPCHILDREN
    !insertmacro focusWindowSize $HWNDPARENT $0 $1 $2 $3
    System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 33, *i 2, i 4)' ; round corners where Windows has them
  FunctionEnd

  Function FocusWindowShow
    ${if} $FocusWindow == ""
      Return
    ${endif}
    ReadINIStr $2 $FocusWindow window w
    ReadINIStr $3 $FocusWindow window h
    ; everything of the installer's own window goes, the page itself takes its whole place
    FindWindow $4 "#32770" "" $HWNDPARENT
    StrCpy $FocusPage $4
    System::Call 'user32::GetWindowLong(p r4, i -16) i .r5'
    IntOp $5 $5 | 0x02000000
    System::Call 'user32::SetWindowLong(p r4, i -16, i r5)' ; WS_CLIPCHILDREN: the page is not wiped under the picture
    System::Call 'user32::GetWindow(p $HWNDPARENT, i 5) p .r5'
    ${doWhile} $5 P<> 0
      ${if} $5 P<> $4
        ShowWindow $5 ${SW_HIDE}
      ${endif}
      System::Call 'user32::GetWindow(p r5, i 2) p .r5'
    ${loop}
    !insertmacro focusWindowSize $4 0 0 $2 $3
    System::Call 'user32::GetWindow(p r4, i 5) p .r5'
    ${doWhile} $5 P<> 0
      ShowWindow $5 ${SW_HIDE}
      System::Call 'user32::GetWindow(p r5, i 2) p .r5'
    ${loop}
    ; the bar
    ReadINIStr $6 $FocusWindow window barx
    ReadINIStr $7 $FocusWindow window bary
    ReadINIStr $8 $FocusWindow window barw
    ReadINIStr $9 $FocusWindow window barh
    System::Call 'user32::CreateWindowEx(i 0, t "msctls_progress32", t "", i 0x40000000, i 0, i 0, i 1, i 1, p r4, p 1902, p 0, p 0) p .r5'
    StrCpy $FocusUnpack $5
    System::Call 'user32::CreateWindowEx(i 0, t "msctls_progress32", t "", i 0x50000001, i r6, i r7, i r8, i r9, p r4, p 1901, p 0, p 0) p .r5'
    StrCpy $FocusBar $5
    System::Call 'uxtheme::SetWindowTheme(p r5, w "", w "")' ; a themed bar has no colours of its own
    System::Call 'user32::SetWindowLong(p r5, i -16, i 0x50000001)' ; a child, visible, smooth
    System::Call 'user32::SetWindowLong(p r5, i -20, i 0)' ; no sunken edge
    ReadINIStr $6 $FocusWindow window fill
    SendMessage $5 0x409 0 $6 ; PBM_SETBARCOLOR
    ReadINIStr $6 $FocusWindow window track
    SendMessage $5 0x2001 0 $6 ; PBM_SETBKCOLOR
    SendMessage $5 0x406 0 100000 ; PBM_SETRANGE32
    ; the picture lies under it
    ReadINIStr $6 $FocusWindow window picture
    System::Call 'user32::LoadImage(p 0, t r6, i 0, i 0, i 0, i 0x2010) p .r7' ; from the file, as a DIB
    System::Call 'user32::CreateWindowEx(i 0, t "STATIC", t "", i 0x5400000E, i 0, i 0, i r2, i r3, p r4, p 1900, p 0, p 0) p .r5' ; visible child, clips its neighbours, a bitmap
    SendMessage $5 0x172 0 $7 ; STM_SETIMAGE
    System::Call 'user32::SetWindowPos(p r5, p 1, i 0, i 0, i 0, i 0, i 0x13)' ; to the bottom
    System::Call 'user32::ShowWindow(p r4, i 5)'
    WriteINIStr $FocusWindow window shown 1 ; Focus, seeing this, ends
  FunctionEnd
!macroend

; the file is named in the command line; the window must have the screen's own pixels, as the picture has
!macro focusWindowStart
  StrCpy $FocusWindow ""
  ${if} ${isUpdated}
  ${andIfNot} ${Silent}
    ${StdUtils.GetParameter} $FocusWindow "window" ""
    ${if} $FocusWindow != ""
      ${ifNot} ${FileExists} "$FocusWindow"
        StrCpy $FocusWindow ""
      ${else}
        System::Call 'user32::SetThreadDpiAwarenessContext(p -4)'
      ${endif}
    ${endif}
  ${endif}
!macroend

; The files begin: the bar goes, Focus ends.
!macro focusWindowBegins
  ${if} $FocusWindow != ""
    SetSilent silent ; the window is there already; the installer's questions ("close Focus, then Retry") answer themselves
    ; The unpacking looks for the control 1004 of the page, the installer goes on counting in its own bar, hidden
    GetDlgItem $0 $FocusPage 1004
    System::Call 'user32::SetWindowLong(p r0, i -12, i 1904)'
    System::Call 'user32::SetWindowLong(p $FocusUnpack, i -12, i 1004)'
    Exec '"$EXEPATH" /S /NCRC --window-bar=$FocusBar --window-unpack=$FocusUnpack'
    ReadINIStr $0 $FocusWindow window pid
    ${if} $0 != ""
      System::Call 'kernel32::OpenProcess(i 0x100000, i 0, i r0) p .r1'
      ${if} $1 P<> 0
        System::Call 'kernel32::WaitForSingleObject(p r1, i 10000)'
        System::Call 'kernel32::CloseHandle(p r1)'
      ${endif}
    ${endif}
  ${endif}
!macroend

; The second copy, at its very start: moves the bar until the window is gone, does nothing else.
!macro focusWindowBarMover
  ${StdUtils.GetParameter} $0 "window-bar" ""
  ${if} $0 != ""
    ${StdUtils.GetParameter} $1 "window-unpack" ""
    SetOutPath $TEMP ; not in the program folder, which is being replaced
    ${for} $9 1 12000 ; ten minutes at most
      System::Call 'user32::IsWindow(p r0) i .r2'
      ${if} $2 = 0
        ${exitFor}
      ${endif}
      SendMessage $0 0x408 0 0 $2 ; PBM_GETPOS
      System::Call 'user32::GetWindowLong(p r0, i -21) i .r3' ; the step, see focusWindowStep
      ${if} $3 = 0
        StrCpy $4 15000
        StrCpy $5 90
      ${else}
        SendMessage $1 0x407 0 0 $6 ; PBM_GETRANGE: the upper end
        SendMessage $1 0x408 0 0 $7
        IntOp $6 $6 / 100
        ${if} $6 < 1
          StrCpy $6 1
        ${endif}
        IntOp $7 $7 / $6
        ${if} $7 < 100
          IntOp $4 $7 * 650
          IntOp $4 $4 + 15000
          StrCpy $5 6
        ${else}
          StrCpy $4 99000
          StrCpy $5 90
        ${endif}
      ${endif}
      ${if} $4 > $2
      ${andIf} $3 < 2
        IntOp $6 $4 - $2
        IntOp $6 $6 / $5
        IntOp $2 $2 + $6
        SendMessage $0 ${PBM_SETPOS} $2 0
      ${endif}
      Sleep 50
    ${next}
    Quit
  ${endif}
!macroend

; 1: the old version is gone, 2: everything is in its place
!macro focusWindowStep STEP POS
  ${if} $FocusWindow != ""
    System::Call 'user32::SetWindowLong(p $FocusBar, i -21, i ${STEP})'
    SendMessage $FocusBar ${PBM_SETPOS} ${POS} 0
  ${endif}
!macroend
!endif

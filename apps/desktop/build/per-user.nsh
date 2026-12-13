; Only the installed copy participates in the current user's Windows startup.
!define TFTGG_INSTALL_MARKER ".tftgg-installed"
!define TFTGG_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"

!ifndef BUILD_UNINSTALLER
  Var tftggPreviousDir
  Var tftggPreviousManaged
!endif

!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

!macro customCheckAppRunning
  Push $0
  Push $1
  Push $2
  Push $3

  StrCpy $1 "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  StrCpy $2 ""
  StrCpy $3 "0"
  !ifndef BUILD_UNINSTALLER
    StrCpy $tftggPreviousManaged "0"
    ReadRegStr $tftggPreviousDir SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ReadRegStr $0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
    !ifdef UNINSTALL_REGISTRY_KEY_2
      ${If} $0 == ""
        ReadRegStr $0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
      ${EndIf}
    !endif
    ${If} $0 != ""
      StrCpy $3 "1"
      ${If} $tftggPreviousDir == ""
        Push "$0"
        Call GetInQuotes
        Pop $0
        ${If} $0 != ""
          Push "$0"
          Call GetFileParent
          Pop $tftggPreviousDir
        ${EndIf}
      ${EndIf}
    ${EndIf}
    ${If} $tftggPreviousDir != ""
      StrCpy $2 "$tftggPreviousDir\${APP_EXECUTABLE_FILENAME}"
      ${If} ${FileExists} "$tftggPreviousDir\${TFTGG_INSTALL_MARKER}"
        StrCpy $tftggPreviousManaged "1"
        StrCpy $3 "0"
      ${EndIf}
    ${EndIf}
  !endif

  ${If} ${FileExists} "$1"
  ${OrIf} $2 != ""
  ${OrIf} $3 == "1"
    ; Old uninstallers can terminate by image name. Do not invoke one while a
    ; matching image is running. New installers only check their exact paths.
    StrCpy $1 "$1|$2|$3"
    System::Call 'kernel32::SetEnvironmentVariableW(w "TFTGG_NSIS_SCOPE", w r1) i.r0'
    ${If} $0 != 0
      nsExec::Exec /TIMEOUT=10000 `"$PowerShellPath" -NoLogo -NoProfile -NonInteractive -Command "$$ErrorActionPreference = 'Stop'; $$target, $$previous, $$legacy = $$env:TFTGG_NSIS_SCOPE.Split('|'); $$target = [IO.Path]::GetFullPath($$target); if ($$previous) { $$previous = [IO.Path]::GetFullPath($$previous) }; $$filter = 'Name=' + [char]39 + [IO.Path]::GetFileName($$target) + [char]39; if (Get-CimInstance -ClassName Win32_Process -Filter $$filter | Where-Object { $$legacy -eq '1' -or !$$_.ExecutablePath -or $$_.ExecutablePath -ieq $$target -or $$_.ExecutablePath -ieq $$previous }) { exit 2 }; exit 0"`
      Pop $0
      System::Call 'kernel32::SetEnvironmentVariableW(w "TFTGG_NSIS_SCOPE", p 0) i'
    ${Else}
      StrCpy $0 "error"
    ${EndIf}
    ${If} $0 != "0"
      ${If} $0 == "2"
        StrCpy $0 "Exit TFTGG from its system tray menu, then run this installer or uninstaller again."
      ${Else}
        StrCpy $0 "Setup could not verify if TFTGG is running. Try again after closing the app."
      ${EndIf}
      DetailPrint "$0"
      ${IfNot} ${Silent}
        MessageBox MB_OK|MB_ICONEXCLAMATION "$0"
      ${EndIf}
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${EndIf}

  Pop $3
  Pop $2
  Pop $1
  Pop $0
  ClearErrors
!macroend

!macro customInstall
  ${If} $installMode == "CurrentUser"
    ClearErrors
    FileOpen $0 "$INSTDIR\${TFTGG_INSTALL_MARKER}" w
    ${If} ${Errors}
      DetailPrint "TFTGG background startup was not configured because the installation marker could not be written."
    ${Else}
      FileClose $0
      ReadRegStr $0 HKCU "${TFTGG_RUN_KEY}" "${APP_ID}"
      StrCpy $1 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --background'
      StrCpy $2 '"$tftggPreviousDir\${APP_EXECUTABLE_FILENAME}" --background'

      ; A missing or customized entry on a managed install is a user decision.
      ; Windows' separate Startup apps enable/disable setting is left alone.
      ${If} $0 != $1
        ${If} $0 == ""
        ${AndIf} $tftggPreviousManaged != "1"
          StrCpy $3 "1"
        ${ElseIf} $0 == $2
        ${AndIf} $tftggPreviousManaged == "1"
          StrCpy $3 "1"
        ${Else}
          StrCpy $3 "0"
        ${EndIf}
        ${If} $3 == "1"
          StrLen $3 "$1"
          ${If} $3 <= 260
            ClearErrors
            WriteRegStr HKCU "${TFTGG_RUN_KEY}" "${APP_ID}" "$1"
            ${If} ${Errors}
              DetailPrint "TFTGG could not register Windows startup."
            ${EndIf}
          ${Else}
            DetailPrint "The installation path is too long to register Windows startup."
          ${EndIf}
        ${EndIf}
      ${EndIf}

      ${IfNot} ${Silent}
        ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--background"
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

!macro customUnInstall
  ${If} $installMode == "CurrentUser"
  ${AndIfNot} ${isUpdated}
    ReadRegStr $0 HKCU "${TFTGG_RUN_KEY}" "${APP_ID}"
    StrCpy $1 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --background'
    ${If} $0 == $1
      DeleteRegValue HKCU "${TFTGG_RUN_KEY}" "${APP_ID}"
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

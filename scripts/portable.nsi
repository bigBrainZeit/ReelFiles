Unicode true
Name "ReelFiles"
OutFile "../release/ReelFiles-Portable-x64.exe"
Icon "../assets/ReelFiles.ico"
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID zlib

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "ReelFiles"
VIAddVersionKey "FileDescription" "ReelFiles Portable (x64)"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "ReelFiles"

Section
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\ReelFiles"
  IfErrors failed
  nsExec::Exec '"$SYSDIR\icacls.exe" "$PLUGINSDIR\ReelFiles" /grant *S-1-15-2-2:(OI)(CI)(RX)'
  Pop $0
  StrCmp $0 "0" 0 failed
  File /r "${APP_DIR}\*"
  IfErrors failed
  System::Call 'kernel32::SetEnvironmentVariable(t "REELFILES_PORTABLE", t "$EXEPATH") i.r1'
  ExecWait '"$PLUGINSDIR\ReelFiles\ReelFiles.exe"' $0
  IfErrors failed
  SetErrorLevel $0
  Goto done

  failed:
    MessageBox MB_OK|MB_ICONSTOP "ReelFiles could not start. Check that you are using 64-bit Windows and have space in your temporary folder."
    SetErrorLevel 1
  done:
    SetOutPath "$TEMP"
SectionEnd

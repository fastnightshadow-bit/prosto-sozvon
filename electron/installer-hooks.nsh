!macro customInstall
  FileOpen $R0 "$INSTDIR\.sozvon-installed" w
  FileWrite $R0 "installer-managed"
  FileClose $R0
!macroend
!macro customUnInstall
  Delete "$INSTDIR\.sozvon-installed"
!macroend

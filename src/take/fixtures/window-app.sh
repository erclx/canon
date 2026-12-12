#!/bin/sh
# Stands in for a desktop app in window.test.ts, recording its pid and then acting as WINDOW_APP_MODE names.
echo $$ >"$PID_FILE"
data=''
for arg in "$@"; do
  case "$arg" in --user-data-dir=*) data="${arg#--user-data-dir=}" ;; esac
done
case "$WINDOW_APP_MODE" in
refused-port)
  # Port 9 is discard, which nothing on a test machine listens on.
  mkdir -p "$data" && printf '9\n/devtools/browser/x\n' >"$data/DevToolsActivePort"
  exec sleep 60
  ;;
silent) exec sleep 60 ;;
*) exit 3 ;;
esac

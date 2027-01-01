#!/usr/bin/env bash
# Stands in for the client in a reopen. It logs each call, lists STUB_SAVED as
# its saved sessions, and prints STUB_PRINTS for a background launch.
set -euo pipefail

echo "$*" >>"$STUB_CALLS"

case "$1" in
agents) echo "$STUB_SAVED" ;;
--bg) echo "$STUB_PRINTS" ;;
stop | rm) ;;
*) exit 2 ;;
esac

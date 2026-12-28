#!/usr/bin/env bash
# Fake claude for src/claude/plugin-update.test.ts. Each plugin's version is a file named by its id beside this script, and an update moves it to 5.1.0 unless the id is listed in the file "refuses".
cd "$(dirname "$0")" || exit 1
case "$2" in
list) printf '[{"id":"canon@canon","version":"%s"},{"id":"canon-media@canon","version":"%s"}]' "$(cat canon@canon)" "$(cat canon-media@canon)" ;;
update)
  grep -qx "$3" refuses && {
    echo "no such version" >&2
    exit 1
  }
  printf 5.1.0 >"$3"
  ;;
esac

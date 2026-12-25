#!/bin/sh
# Fake binary for the git hook tests in src/hooks/. Answers --help from the file
# beside it named <self>.usage, logs every other call to <self>.log, and exits
# with the code in <self>.exit when that file is there.
for arg in "$@"; do
  if [ "$arg" = "--help" ]; then
    cat "$0.usage"
    exit 0
  fi
done
echo "$*" >>"$0.log"
[ ! -f "$0.exit" ] || exit "$(cat "$0.exit")"

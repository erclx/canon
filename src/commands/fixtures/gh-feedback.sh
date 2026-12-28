#!/bin/sh
# Fake gh for the filing tests in src/commands/feedback.test.ts. Reads FAKE_LOG, FAKE_LIST_FAIL, and FAKE_LABELS.
case "$1 $2" in
"label list")
  [ -n "$FAKE_LIST_FAIL" ] && exit 1
  printf '%s' "$FAKE_LABELS"
  ;;
"issue view") echo '{"state":"OPEN","labels":[{"name":"feedback"}]}' ;;
"issue comment") echo "https://github.com/erclx/canon/issues/$3#issuecomment-1" ;;
"issue create")
  while [ $# -gt 0 ]; do
    [ "$1" = "--label" ] && printf '%s\n' "$2" >>"$FAKE_LOG"
    shift
  done
  echo "https://github.com/erclx/canon/issues/1"
  ;;
*) exit 1 ;;
esac

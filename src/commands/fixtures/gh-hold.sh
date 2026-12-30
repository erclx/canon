#!/bin/sh
# Fake gh for src/commands/pr/hold.test.ts. FAKE_DIR/held and FAKE_DIR/label exist while the
# pull request is held and while the repository carries the label.
echo "$*" >>"$FAKE_DIR/calls"
case "$*" in
*"-X POST"*/issues/7/labels*)
  [ -e "$FAKE_DIR/label" ] || exit 1
  touch "$FAKE_DIR/held"
  ;;
*"-X DELETE"*/issues/7/labels/hold*) rm -f "$FAKE_DIR/held" ;;
*"-X POST"*/labels*) touch "$FAKE_DIR/label" ;;
*/labels/hold*)
  [ -e "$FAKE_DIR/label" ] && echo '{"name":"hold"}' && exit 0
  echo "gh: Not Found (HTTP 404)" >&2
  exit 1
  ;;
*/pulls/7*)
  labels='[]'
  [ -e "$FAKE_DIR/held" ] && labels='[{"name":"hold"}]'
  printf '{"number":7,"state":"open","merged_at":null,"labels":%s}' "$labels"
  ;;
*/pulls/404*)
  echo "gh: Not Found (HTTP 404)" >&2
  exit 1
  ;;
*) exit 1 ;;
esac

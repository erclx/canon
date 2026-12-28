#!/usr/bin/env bash
# Fake bun for src/tooling/screenshot-trap.test.ts. The capture starts one more
# server the way the harness does, detached and written down for the trap, then
# runs until it is ended.
if [[ "$1 $2" == "run build" ]]; then exit 0; fi
if [[ "$1 $2" == "run preview" ]]; then
  touch "$READY_MARKER"
  exec sleep 60
fi
if [[ "$1" == "e2e/screenshot.ts" ]]; then
  echo "$$" >"$CAPTURE_SERVERS_DIR/harness.pid"
  extra=$(node -e "const c = require('child_process').spawn('sleep', ['60'], { detached: true, stdio: 'ignore' }); c.unref(); console.log(c.pid)")
  echo "$extra $EXTRA_PORT" >>"$CAPTURE_SERVERS_DIR/servers"
  echo "$$ $extra $CAPTURE_SERVERS_DIR" >"$STARTED_MARKER.tmp"
  mv "$STARTED_MARKER.tmp" "$STARTED_MARKER"
  exec sleep 60
fi
exit 1

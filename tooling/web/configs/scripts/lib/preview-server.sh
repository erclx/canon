#!/usr/bin/env bash
# Sourced, not executed. Builds the site, serves it in the background on
# PREVIEW_PORT, and blocks until it answers or exits with an error, for the
# screenshot scripts to share.
set -euo pipefail

: "${PREVIEW_PORT:=4173}"

if curl -sSf "http://localhost:$PREVIEW_PORT/" >/dev/null 2>&1; then
  echo "Port $PREVIEW_PORT already in use. Stop the listening process, or rerun with an offset that moves the preview and this check together, by prefixing the same command with WORKTREE_PORT_OFFSET=100" >&2
  exit 1
fi

bun run build

# The capture harness writes its own pid and each further server it starts here,
# beside the copies those servers save into, so one trap ends them all.
CAPTURE_SERVERS_DIR="$(mktemp -d)"
export CAPTURE_SERVERS_DIR
PREVIEW_PID=""

end_port() {
  local pid
  command -v lsof >/dev/null 2>&1 || return 0
  for pid in $(lsof -ti tcp:"$1" 2>/dev/null); do
    kill "$pid" 2>/dev/null || true
  done
}

# Waits up to 2s for a process, or a group given as -<pid>, then stops it hard.
end_process() {
  kill -- "$1" 2>/dev/null || return 0
  for _ in $(seq 1 20); do
    kill -0 -- "$1" 2>/dev/null || return 0
    sleep 0.1
  done
  kill -9 -- "$1" 2>/dev/null || true
}

end_previews() {
  local pid port
  # The harness goes first, since one still running could start another server.
  if [[ -f "$CAPTURE_SERVERS_DIR/harness.pid" ]]; then
    end_process "$(cat "$CAPTURE_SERVERS_DIR/harness.pid")"
  fi
  if [[ -n "$PREVIEW_PID" ]]; then
    kill "$PREVIEW_PID" 2>/dev/null || true
  fi
  end_port "$PREVIEW_PORT"
  if [[ -f "$CAPTURE_SERVERS_DIR/servers" ]]; then
    while read -r pid port; do
      end_process "-$pid"
      end_port "$port"
    done <"$CAPTURE_SERVERS_DIR/servers"
  fi
  if ! command -v lsof >/dev/null 2>&1; then
    echo "lsof not found on PATH; cannot confirm the preview port is clear of a detached grandchild." >&2
  fi
  if [[ -n "$PREVIEW_PID" ]]; then
    wait "$PREVIEW_PID" 2>/dev/null || true
  fi
  rm -rf "$CAPTURE_SERVERS_DIR" || true
}
trap end_previews EXIT

bun run preview >/dev/null 2>&1 &
PREVIEW_PID=$!

for _ in $(seq 1 40); do
  if curl -sSf "http://localhost:$PREVIEW_PORT/" >/dev/null 2>&1; then
    break
  fi
  sleep 0.25
done

if ! curl -sSf "http://localhost:$PREVIEW_PORT/" >/dev/null 2>&1; then
  echo "Preview server not responding on port $PREVIEW_PORT after 10s. If PREVIEW_PORT was set by hand, the preview bound its own port instead, so set WORKTREE_PORT_OFFSET rather than PREVIEW_PORT." >&2
  exit 1
fi

#!/usr/bin/env bash

# Bounded, since a read with no payload would hold the session open.
IFS= read -r -d '' -t 2 input
[ -n "$input" ] || {
  printf '%s reads a Claude Code hook payload on stdin and cannot be run by hand.\n' "${0##*/}" >&2
  exit 1
}

tool=$(printf '%s' "$input" | jq -r '.tool_name // empty')
[ "$tool" = "WebSearch" ] || exit 0

# Without a session id there is no stable key to dedupe on, and a shared marker
# would silence every later session, so stay quiet rather than guess one.
session=$(printf '%s' "$input" | jq -r '.session_id // empty')
[ -n "$session" ] || exit 0

key=$(printf '%s' "$session" | tr -c 'A-Za-z0-9' '_')
project="${CLAUDE_PROJECT_DIR:-.}"
marker_dir="$project/.canon/tmp/hooks/search-reminder"
marker="$marker_dir/$key"
[ -f "$marker" ] && exit 0
mkdir -p "$marker_dir"
: >"$marker"

msg='The canon:search-craft skill carries the step before a web search, being the field and the sources it trusts, and it has not loaded in this session.'
jq -nc --arg msg "$msg" '{hookSpecificOutput:{hookEventName:"PreToolUse",additionalContext:$msg}}'

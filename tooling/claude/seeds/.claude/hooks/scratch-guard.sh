#!/usr/bin/env bash

# Bounded, since a read with no payload would hold the session open.
IFS= read -r -d '' -t 2 input
[ -n "$input" ] || {
  printf '%s reads a Claude Code hook payload on stdin and cannot be run by hand.\n' "${0##*/}" >&2
  exit 1
}

tool=$(printf '%s' "$input" | jq -r '.tool_name // empty')
case "$tool" in
Write | Edit) ;;
*) exit 0 ;;
esac

file_path=$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty')
[ -n "$file_path" ] || exit 0

case "$file_path" in
*/.canon/tmp/*) exit 0 ;;
esac

# A background session's own temp folder, matched by shape since this hook's
# environment may not carry CLAUDE_JOB_DIR.
case "$file_path" in
*/.claude/jobs/*/tmp/*) exit 0 ;;
esac

# The project root is stripped rather than exited on, so a root under a tmp
# segment never trips the match and <project>/tmp/ still warns.
matched=$file_path
if [ -n "${CLAUDE_PROJECT_DIR:-}" ]; then
  case "$file_path" in
  "$CLAUDE_PROJECT_DIR"/*) matched=${file_path#"$CLAUDE_PROJECT_DIR"} ;;
  esac
fi

case "$matched" in
*/tmp/* | *\\tmp\\* | */Temp/* | *\\Temp\\* | */var/folders/*) ;;
*) exit 0 ;;
esac

session=$(printf '%s' "$input" | jq -r '.session_id // "none"')
key=$(printf '%s' "$session" | tr -c 'A-Za-z0-9' '_')
project="${CLAUDE_PROJECT_DIR:-.}"
marker_dir="$project/.canon/tmp/hooks/scratch-guard"
marker="$marker_dir/$key"
[ -f "$marker" ] && exit 0
mkdir -p "$marker_dir"
: >"$marker"

msg="This write targets system temp. The project's scratch folder is .canon/tmp/<slug>/ at the project root, per the Scratch rule (scratch.md, under canon/ in the installed governance rules)."
jq -nc --arg msg "$msg" '{hookSpecificOutput:{hookEventName:"PreToolUse",additionalContext:$msg}}'

#!/usr/bin/env bash

# Regenerates the ignored `tasks` folder's index.md, which the whole-repo walk
# skips, so this hook is its only trigger.

# Bounded, since a read with no payload would hold the session open.
IFS= read -r -d '' -t 2 input
[ -n "$input" ] || {
  printf '%s reads a Claude Code hook payload on stdin and cannot be run by hand.\n' "${0##*/}" >&2
  exit 1
}

tool=$(printf '%s' "$input" | jq -r '.tool_name // empty')
case "$tool" in
Write | Edit | MultiEdit) ;;
*) exit 0 ;;
esac

file_path=$(printf '%s' "$input" | jq -r '.tool_input.file_path // empty')
[ -n "$file_path" ] || exit 0

# A `case` `*` crosses `/`, so an unrendered subfolder exits first. The root
# comes from the path, since the board sits outside a linked worktree.
case "$file_path" in
*/.canon/tasks/index.md | */.canon/tasks/archive/* | */.canon/tasks/declined/*) exit 0 ;;
*/.claude/tasks/index.md | */.claude/tasks/archive/* | */.claude/tasks/declined/*) exit 0 ;;
*/.canon/tasks/*.md)
  folder=tasks
  base=.canon
  ;;
*/.claude/tasks/*.md)
  folder=tasks
  base=.claude
  ;;
*) exit 0 ;;
esac
root="${file_path%/"$base/$folder"/*}"
index="$base/$folder/index.md"
[ -n "$root" ] || exit 0

if ! command -v canon >/dev/null 2>&1; then
  msg="canon is not on PATH, so $index was not regenerated and is now stale. Install the toolkit CLI or run canon indexes regen by hand."
  jq -nc --arg msg "$msg" \
    '{hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:$msg}}'
  exit 0
fi

# Auto-stage would add record files to whatever commit is being assembled.
output=$(canon indexes regen --no-stage --root "$root" "$file_path" 2>&1) && exit 0

# No gate stage reaches this ignored folder, so a failure is reported here.
errors=$(printf '%s\n' "$output" | grep '^ERROR: ' | head -5)
[ -n "$errors" ] || errors="$output"

msg="The $folder index regen failed, so $index is now stale. Fix the frontmatter and save again. $errors"
jq -nc --arg msg "$msg" \
  '{hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:$msg}}'
exit 0

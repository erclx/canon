#!/usr/bin/env bash

# Claude Code closes stdin after the payload, and an unbounded read with nothing
# feeding it holds the session open. macOS ships no `timeout`, so `read` bounds it.
IFS= read -r -d '' -t 2 input
[ -n "$input" ] || {
  printf '%s reads a Claude Code hook payload on stdin and cannot be run by hand.\n' "${0##*/}" >&2
  exit 1
}

# Exit 1 rather than 2 when nothing was measured, since 2 forces a continuation
# and would trap a session the hook cannot check.
unread() {
  printf 'Reply-check: the final reply was not checked. %s\n' "$1" >&2
  exit 1
}

command -v jq >/dev/null 2>&1 || unread 'Found no `jq` on PATH.'

event=$(printf '%s' "$input" | jq -r '.hook_event_name // empty' 2>/dev/null) ||
  unread 'The payload did not parse.'
[ "$event" = "Stop" ] || exit 0

# The forced continuation carries the field true, so passing it fires the block once.
stop_hook_active=$(printf '%s' "$input" | jq -r '.stop_hook_active // false')
[ "$stop_hook_active" = "true" ] && exit 0

reply=$(printf '%s' "$input" | jq -r '.last_assistant_message // empty')
transcript_path=$(printf '%s' "$input" | jq -r '.transcript_path // empty')
prompt_id=$(printf '%s' "$input" | jq -r '.prompt_id // empty')

# An ordinary turn exits before spawning: no link, no 8-hex token, and no write
# after the turn's first line in the transcript's tail. A turn it cannot place goes on.
tail_bytes=$((4 * 1024 * 1024))
token='(^|[^0-9A-Za-z/])[0-9a-f]{8}([^0-9A-Za-z/]|$)'
turn_may_write() {
  [ -n "$transcript_path" ] && [ -f "$transcript_path" ] && [ -n "$prompt_id" ] || return 1
  case "$prompt_id" in
  *[!0-9A-Za-z_-]*) return 0 ;;
  esac
  local needle="\"promptId\":\"$prompt_id\""
  tail -c "$tail_bytes" "$transcript_path" | grep -Fq -- "$needle" || return 0
  tail -c "$tail_bytes" "$transcript_path" |
    sed -n "/$needle/,\$p" |
    grep -Eq '"name":"(Write|Edit|MultiEdit)"'
}
case "$reply" in
*']('*) ;;
*) [[ $reply =~ $token ]] || turn_may_write || exit 0 ;;
esac

# The verb resolves links against the main root of the session's own cwd.
cwd=$(printf '%s' "$input" | jq -r '.cwd // empty')
[ -n "$cwd" ] && [ -d "$cwd" ] || unread 'The payload carried no working directory that exists.'

# A checkout runs its own `src/cli.ts`, so the hook reads the verb under test, and
# falls back to the installed binary. The seeded copy keeps the binary alone.
root="${CLAUDE_PROJECT_DIR:-.}"
if [ -f "$root/src/cli.ts" ] && command -v bun >/dev/null 2>&1; then
  record=$(cd "$cwd" && printf '%s' "$input" | bun "$root/src/cli.ts" hooks reply-check --json 2>/dev/null)
elif command -v canon >/dev/null 2>&1; then
  record=$(cd "$cwd" && printf '%s' "$input" | canon hooks reply-check --json 2>/dev/null)
else
  unread "Resolved neither the checkout CLI at $root/src/cli.ts nor an installed \`canon\` binary. Install one with \`bun add -g @erclx/canon\`."
fi

# The record decides, since a binary predating the verb exits 1 with no record.
ok=$(printf '%s' "$record" | jq -r 'if .ok == true then "true" elif .ok == false then "false" else empty end' 2>/dev/null)
case "$ok" in
true)
  unchecked=$(printf '%s' "$record" | jq -r '.unchecked // [] | join(", ")')
  [ -z "$unchecked" ] && exit 0
  unread "The $unchecked check could not run. $(printf '%s' "$record" | jq -r '.message // empty')"
  ;;
false)
  printf '%s\n' "$(printf '%s' "$record" | jq -r '.message')" >&2
  exit 2
  ;;
*) unread 'The reply check returned no record. An installed `canon` that predates `canon hooks reply-check` does this.' ;;
esac

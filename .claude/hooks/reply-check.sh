#!/usr/bin/env bash

# Claude Code sends a payload and closes stdin. A bare read with nothing feeding
# it blocks forever and holds the session open, so the read is bounded. `read`
# rather than `timeout cat`, which macOS does not ship.
IFS= read -r -d '' -t 2 input
[ -n "$input" ] || {
  printf '%s reads a Claude Code hook payload on stdin and cannot be run by hand.\n' "${0##*/}" >&2
  exit 1
}

# A failure to measure exits 1 rather than 2. Exit 2 forces the session to
# continue, and a hook that cannot read `stop_hook_active` would then block
# every continuation too.
unread() {
  printf 'Reply-check: the final reply was not checked. %s\n' "$1" >&2
  exit 1
}

command -v jq >/dev/null 2>&1 || unread 'Found no `jq` on PATH.'

event=$(printf '%s' "$input" | jq -r '.hook_event_name // empty' 2>/dev/null) ||
  unread 'The payload did not parse.'
[ "$event" = "Stop" ] || exit 0

# The forced continuation after a block fires this hook again with the field
# true. Passing it before any check is what makes the block fire once.
stop_hook_active=$(printf '%s' "$input" | jq -r '.stop_hook_active // false')
[ "$stop_hook_active" = "true" ] && exit 0

reply=$(printf '%s' "$input" | jq -r '.last_assistant_message // empty')
transcript_path=$(printf '%s' "$input" | jq -r '.transcript_path // empty')
prompt_id=$(printf '%s' "$input" | jq -r '.prompt_id // empty')

# The ordinary turn leaves before anything spawns: a reply with no link and no
# 8-hex token, from a turn whose tail holds no write. The tail read starts at
# the turn's first line when that sits in the last 4 MB, and a longer turn or
# an id this cannot place goes to the verb rather than passing.
token='(^|[^0-9A-Za-z/])[0-9a-f]{8}([^0-9A-Za-z/]|$)'
turn_may_write() {
  [ -n "$transcript_path" ] && [ -f "$transcript_path" ] && [ -n "$prompt_id" ] || return 1
  case "$prompt_id" in
  *[!0-9A-Za-z_-]*) return 0 ;;
  esac
  local needle="\"promptId\":\"$prompt_id\""
  tail -c 4194304 "$transcript_path" | grep -Fq -- "$needle" || return 0
  tail -c 4194304 "$transcript_path" |
    sed -n "/$needle/,\$p" |
    grep -Eq '"name":"(Write|Edit|MultiEdit)"'
}
case "$reply" in
*']('*) ;;
*) [[ $reply =~ $token ]] || turn_may_write || exit 0 ;;
esac

# The verb resolves a relative link against the main worktree root, read from
# the directory the session stands in, so the payload's cwd is named rather than
# inherited from wherever the hook was spawned.
cwd=$(printf '%s' "$input" | jq -r '.cwd // empty')
[ -n "$cwd" ] && [ -d "$cwd" ] || unread 'The payload carried no working directory that exists.'

# A checkout carrying the CLI source runs that source, so the hook and the build
# under test read one verb. A tree without it falls back to the binary, and a
# machine with neither says so. The seeded copy keeps the binary alone.
root="${CLAUDE_PROJECT_DIR:-.}"
if [ -f "$root/src/cli.ts" ] && command -v bun >/dev/null 2>&1; then
  record=$(cd "$cwd" && printf '%s' "$input" | bun "$root/src/cli.ts" hooks reply-check --json 2>/dev/null)
elif command -v canon >/dev/null 2>&1; then
  record=$(cd "$cwd" && printf '%s' "$input" | canon hooks reply-check --json 2>/dev/null)
else
  unread "Resolved neither the checkout CLI at $root/src/cli.ts nor an installed \`canon\` binary. Install one with \`bun add -g @erclx/canon\`."
fi

# The record decides rather than the exit code. A binary predating the verb
# exits 1 on an unknown command, which is the code a finding also leaves, and
# it writes no record.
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

#!/usr/bin/env bash
# Runs one canon check from the plugin, starting `canon hooks check <name>` only
# on a payload the check could act on. It fires on every matching call in every
# project, so an ordinary call has to end here, in the shell.

name=${1:-}

# The first byte is bounded, since a read with no payload would hold the session
# open. The rest comes through `cat`, since `read` takes a byte at a time and its
# bound cuts a payload of a few megabytes short.
IFS= read -r -d '' -n 1 -t 2 input
[ -n "$input" ] || {
  printf '%s reads a Claude Code hook payload on stdin and cannot be run by hand.\n' "${0##*/}" >&2
  exit 1
}
input=$input$(cat)

# The session may start in a subfolder, so the project is the nearest folder up
# to the repository root holding a stamp, at any path `readStamp` takes.
root=${CLAUDE_PROJECT_DIR:-$PWD}
until [ -f "$root/canon/config/config.json" ] ||
  [ -f "$root/.claude/canon/config.json" ] ||
  [ -f "$root/.claude/aitk/config.json" ] || # canon-keep-retired
  [ -f "$root/.claude/aitk.json" ]; do       # canon-keep-retired
  parent=${root%/*}
  [ ! -e "$root/.git" ] && [ "$parent" != "$root" ] || exit 0
  root=$parent
done

# A project still holding the script runs it from its own settings.
[ -e "$root/.claude/hooks/$name.sh" ] && exit 0

# Lifts the first field of these names into $value as raw JSON text, and fails
# where the payload carries none.
field() {
  local re="\"($1)\":\"(([^\"\\\\]|\\\\.)*)\""
  value=''
  [[ $input =~ $re ]] && value=${BASH_REMATCH[2]}
}

# Whether this session already had the note this check gives once.
noted() {
  field session_id && [ -f "$root/.canon/tmp/hooks/$name/${value//[!A-Za-z0-9]/_}" ]
}

# Whether the turn wrote a file, read off the transcript's tail. A turn it cannot
# place counts as one that did.
turn_may_write() {
  local transcript prompt tail_bytes=$((4 * 1024 * 1024))
  field transcript_path && [ -f "$value" ] || return 1
  transcript=$value
  field prompt_id && [ -n "$value" ] || return 1
  prompt=$value
  case $prompt in *[!0-9A-Za-z_-]*) return 0 ;; esac
  tail -c "$tail_bytes" "$transcript" | grep -Fq -- "\"promptId\":\"$prompt\"" || return 0
  tail -c "$tail_bytes" "$transcript" | sed -n "/\"promptId\":\"$prompt\"/,\$p" |
    grep -Eq '"name":"(Write|Edit|MultiEdit)"'
}

# Whether the check has anything to judge. An arm may let through a call the check
# then passes, and never drops one it would act on or a payload it cannot read.
applies() {
  case $name in
  board-validate)
    field file_path || return 0
    case $value in
    */.canon/tasks/priority.md) return 0 ;;
    */.claude/tasks/priority.md) return 0 ;; # canon-keep-record-root
    esac
    ;;
  plan-guard)
    # A write names its plan in one field, so text quoting a plan starts nothing.
    case $input in *.canon/plans/*) ;; *) return 1 ;; esac
    field 'command|file_path' || return 0
    case $value in *.canon/plans/*) return 0 ;; esac
    ;;
  pr-create-log)
    case $input in *'gh pr create'* | *'opened=true'*) ;; *) return 1 ;; esac
    case $input in *'https://github.com/'*'/pull/'*) return 0 ;; esac
    ;;
  records-index)
    field file_path || return 0
    case $value in
    */.canon/tasks/index.md | */.canon/tasks/archive/* | */.canon/tasks/declined/*) ;;
    */.claude/tasks/index.md | */.claude/tasks/archive/* | */.claude/tasks/declined/*) ;; # canon-keep-record-root
    */.canon/tasks/*.md) return 0 ;;
    */.claude/tasks/*.md) return 0 ;; # canon-keep-record-root
    esac
    ;;
  records-push)
    local main=${root%/.claude/worktrees/*}
    [ -d "$main/.canon/.records.git" ] && return 0
    [ -d "$main/.claude/.records.git" ] && return 0 # canon-keep-record-root
    ;;
  reply-check)
    # The continuation a block forced carries the field true.
    case $input in *'"stop_hook_active":true'*) return 1 ;; esac
    local id='(^|[^0-9A-Za-z/]|\\[bfnrt])[0-9a-f]{8}([^0-9A-Za-z/]|$)'
    field last_assistant_message
    case $value in *']('*) return 0 ;; esac
    [[ $value =~ $id ]] || turn_may_write
    return
    ;;
  review-post-scan)
    case $input in *'gh api'*) return 0 ;; esac
    ;;
  scratch-guard)
    field file_path || return 0
    case $value in */.canon/tmp/* | */.claude/jobs/*/tmp/*) return 1 ;; esac
    case /${value#"$root"/} in
    */tmp/* | *'\\tmp\\'* | */Temp/* | *'\\Temp\\'* | */var/folders/*) ! noted && return 0 ;;
    esac
    ;;
  search-reminder)
    ! noted && return 0
    ;;
  standards-audit)
    field 'file_path|filePath' || return 0
    case $value in
    *.claude/review/* | *.claude/plans/*) ;; # canon-keep-record-root
    *.canon/tmp/* | *.canon/review/* | *.canon/plans/*) ;;
    *.md) return 0 ;;
    esac
    ;;
  *) return 0 ;;
  esac
  return 1
}
applies || exit 0

if ! command -v canon >/dev/null 2>&1; then
  printf 'The canon %s check did not run, since no `canon` binary is on PATH. Install one with `bun add -g @erclx/canon`.\n' "$name" >&2
  exit 1
fi

# Claude Code gives every plugin's `SessionEnd` hooks 1.5 seconds between them
# whatever timeout they set, which a push outlasts, so the backup is let go.
if [ "$name" = records-push ]; then
  (printf '%s' "$input" | CLAUDE_PROJECT_DIR=$root nohup canon hooks check "$name" &) >/dev/null 2>&1
  exit 0
fi

# Stdout is the hook protocol and passes through. Stderr is held, so a canon with
# no such verb is named as the cause ahead of its own usage error.
{
  message=$(printf '%s' "$input" | CLAUDE_PROJECT_DIR=$root canon hooks check "$name" 2>&1 >&3)
  code=$?
} 3>&1
case $code in
0 | 2)
  [ -z "$message" ] || printf '%s\n' "$message" >&2
  exit "$code"
  ;;
esac
case $message in
*'unknown command'*) message="The canon $name check did not run, since the installed canon is older than the plugin. Update it with \`canon upgrade\`." ;;
'') message="The canon $name check did not run. \`canon hooks check\` exited $code with no reason." ;;
esac
printf '%s\n' "$message" >&2
exit 1

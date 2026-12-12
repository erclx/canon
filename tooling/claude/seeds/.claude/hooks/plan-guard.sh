#!/usr/bin/env bash

# A new plan passes only on an unspent `canon:plan-change` invocation or an
# `auto-ship` naming its path, which `canon hooks plan-guard` judges. It backs
# the rule up, since a hook fails open on a timeout or an unread input.
IFS= read -r -d '' -t 2 input
[ -n "$input" ] || {
  printf '%s reads a Claude Code hook payload on stdin and cannot be run by hand.\n' "${0##*/}" >&2
  exit 1
}

# Bash is the highest-frequency tool, so the one field a write names is lifted
# out of the raw payload and tested here, and a payload naming no plan never
# starts the runtime.
field_re='"(command|file_path)":"(([^"\\]|\\.)*)"'
[[ $input =~ $field_re ]] || exit 0
case "${BASH_REMATCH[2]}" in
*.canon/plans/*) ;;
*) exit 0 ;;
esac

# A project has no checkout of the CLI, so this resolves the installed binary
# alone. Exit 1 reports without blocking, so a machine that cannot judge the
# write says so rather than passing it in silence.
if command -v canon >/dev/null 2>&1; then
  printf '%s' "$input" | canon hooks plan-guard >/dev/null
else
  printf 'Plan guard: the write was not judged. Found no `canon` binary on PATH. Install one with `bun add -g @erclx/canon`.\n' >&2
  exit 1
fi
code=$?
case $code in 0 | 2) exit "$code" ;; esac
printf 'Plan guard: `canon hooks plan-guard` exited %s, so the write was not judged. An installed `canon` that predates the verb exits this way.\n' "$code" >&2
exit 1

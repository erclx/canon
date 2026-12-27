#!/usr/bin/env bash
# Fake gh for `canon pr post`. Keeps each write's call and stdin under FAKE_GH_DIR,
# and fails a write with the stderr in `$FAKE_GH_DIR/fail` when that file is there,
# printing `$FAKE_GH_DIR/fail-body` on stdout first, as gh prints a refusal's JSON.
# Is logged in as `me`, knows the commit `bbbbbbb`, and lists the reviews in `$FAKE_GH_DIR/reviews.json`,
# failing that read when the file is absent.
dir="$FAKE_GH_DIR"
case "$*" in
*'-X '*)
  printf '%s\n' "$*" >>"$dir/writes"
  cat >"$dir/payload.json"
  if [ -f "$dir/fail" ]; then
    [ -f "$dir/fail-body" ] && cat "$dir/fail-body"
    cat "$dir/fail" >&2
    exit 1
  fi
  printf '{"id":11,"html_url":"https://github.com/o/r/pull/7#x"}'
  ;;
*issues/comments/11*) printf '{"issue_url":"https://api.github.com/repos/o/r/issues/7","created_at":"2026-12-27T11:00:00Z"}' ;;
*commits/bbbbbbb*) printf '{"sha":"%s"}' "$(printf 'b%.0s' {1..40})" ;;
*commits/*)
  echo 'gh: No commit found for SHA (HTTP 422)' >&2
  exit 1
  ;;
'api user '*) printf '{"login":"me"}' ;;
*pulls/7/files*) printf '[{"filename":"src/a.ts","status":"modified"}]' ;;
*pulls/7/reviews*)
  if [ ! -f "$dir/reviews.json" ]; then
    echo 'gh: Bad Gateway (HTTP 502)' >&2
    exit 1
  fi
  cat "$dir/reviews.json"
  ;;
*pulls/7*)
  # Stands in for a file something else rewrites between the scan and the post.
  [ -f "$dir/rewrite" ] && printf 'swapped' >"$(cat "$dir/rewrite")"
  printf '{"number":7,"html_url":"https://github.com/o/r/pull/7","head":{"ref":"feat/x","sha":"%s"}}' "$(printf 'a%.0s' {1..40})"
  ;;
*)
  echo 'gh: Not Found (HTTP 404)' >&2
  exit 1
  ;;
esac

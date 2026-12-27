#!/usr/bin/env bash
# Fake gh for `canon pr post`. Keeps each write's call and stdin under FAKE_GH_DIR,
# and fails a write with the stderr in `$FAKE_GH_DIR/fail` when that file is there,
# printing `$FAKE_GH_DIR/fail-body` on stdout first, as gh prints a refusal's JSON.
# Is logged in as `me`, knows the commit `bbbbbbb`, and lists the reviews in `$FAKE_GH_DIR/reviews.json`,
# failing that read when the file is absent. Answers a compare with one hunk of `src/a.ts`, lines 1 to 6,
# lists the inline comments in `$FAKE_GH_DIR/inline.json`, and keeps every payload in `payloads`, one a line.
dir="$FAKE_GH_DIR"
case "$*" in
*'-X '*)
  printf '%s\n' "$*" >>"$dir/writes"
  cat >"$dir/payload.json"
  cat "$dir/payload.json" >>"$dir/payloads"
  echo >>"$dir/payloads"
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
*compare/main...*) printf '{"files":[{"filename":"src/a.ts","patch":"@@ -1,3 +1,6 @@"},{"filename":"logo.png","patch":null}]}' ;;
*pulls/7/comments*) cat "$dir/inline.json" 2>/dev/null || printf '[]' ;;
*pulls/comments/44*) printf '{"pull_request_url":"https://api.github.com/repos/o/r/pulls/7","in_reply_to_id":30}' ;;
*pulls/comments/45*) printf '{"pull_request_url":"https://api.github.com/repos/o/r/pulls/8"}' ;;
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
  printf '{"number":7,"html_url":"https://github.com/o/r/pull/7","head":{"ref":"feat/x","sha":"%s"},"base":{"ref":"main"}}' "$(printf 'a%.0s' {1..40})"
  ;;
*)
  echo 'gh: Not Found (HTTP 404)' >&2
  exit 1
  ;;
esac

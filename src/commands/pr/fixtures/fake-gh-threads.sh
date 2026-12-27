#!/usr/bin/env bash
# Fake gh for `canon pr resolve` and `canon pr thread --threads`. Pull request 7
# holds the threads in `$FAKE_GH_DIR/threads-<cursor>.json`, the first page under
# `threads-.json`, and lists the comments in `$FAKE_GH_DIR/inline.json`. Keeps the
# node id of each resolve in `resolved`, and fails one named in `$FAKE_GH_DIR/refuse`.
dir="$FAKE_GH_DIR"
value() { printf '%s\n' "$*" | tr ' ' '\n' | sed -n "s/^$name=//p" | head -n 1; }
case "$*" in
'api rate_limit'*) printf '{}' ;;
*resolveReviewThread*)
  name=id id=$(value "$*")
  if [ -f "$dir/refuse" ] && [ "$id" = "$(cat "$dir/refuse")" ]; then
    echo 'gh: Resource not accessible (HTTP 403)' >&2
    exit 1
  fi
  printf '%s\n' "$id" >>"$dir/resolved"
  printf '{"data":{"resolveReviewThread":{"thread":{"isResolved":true}}}}'
  ;;
*graphql*)
  name=number number=$(value "$*")
  name=after after=$(value "$*")
  if [ "$number" != 7 ]; then
    printf '{"data":{"repository":{"pullRequest":null}}}'
    echo 'gh: Could not resolve to a PullRequest with the number of 8.' >&2
    exit 1
  fi
  [ -f "$dir/threads-$after.json" ] || exit 1
  cat "$dir/threads-$after.json"
  ;;
*pulls/7/comments*) cat "$dir/inline.json" ;;
*pulls/7/reviews* | *issues/7/comments*) printf '[]' ;;
*pulls/7*) printf '{"number":7,"head":{"ref":"feat/x","sha":"a"}}' ;;
*)
  echo 'gh: Not Found (HTTP 404)' >&2
  exit 1
  ;;
esac

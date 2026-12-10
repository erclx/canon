#!/usr/bin/env bash
# Fake canon for src/claude/orchestrate-poll.test.ts. Answers review-state, lift, evidence, list, and thread from FAKE_FIXTURES.
# list and thread read the files the gh fake reads, and canon-lacks-reads makes both answer as a binary older than them.
fx="$FAKE_FIXTURES"
if [ "$1 $2" = "pr list" ] || [ "$1 $2" = "pr thread" ]; then
  if [ -f "$fx/canon-lacks-reads" ]; then
    echo "error: unknown command '$2'" >&2
    exit 1
  fi
  echo "$2 $3" >>"$fx/canon-reads"
fi
if [ "$1 $2" = "pr list" ]; then
  echo read >>"$fx/list-reads"
  if [ -f "$fx/list-unreadable" ]; then
    echo '{"reason":"gh-failed"}'
    exit 1
  fi
  numbers=7
  [ -f "$fx/open.txt" ] && numbers=$(cat "$fx/open.txt")
  pulls=$(for n in $numbers; do printf '{"number":%s,"headRef":"","title":""}\n' "$n"; done | paste -sd, -)
  echo "{\"pulls\":[$pulls]}"
  exit 0
fi
if [ "$1 $2" = "pr thread" ]; then
  if [ -f "$fx/unreadable" ] || [ -f "$fx/comments-unreadable" ]; then
    echo '{"reason":"gh-failed"}'
    exit 1
  fi
  camel='s/"commit_id":/"commitId":/; s/"submitted_at":/"submittedAt":/; s/"created_at":/"createdAt":/'
  reviews=$(sed "$camel" "$fx/reviews-$3.jsonl" | paste -sd, -)
  comments=$(sed "$camel" "$fx/comments-$3.jsonl" | paste -sd, -)
  echo "{\"number\":$3,\"reviews\":[$reviews],\"comments\":[$comments]}"
  exit 0
fi
if [ "$1 $2" = "pr review-state" ]; then
  cat "$fx/scope-$3.json"
  exit 0
fi
if [ "$1 $2" = "pr lift" ] && [ -f "$fx/lift-$3.json" ]; then
  cat "$fx/lift-$3.json"
  exit 1
fi
if [ "$1 $2" = "pr evidence" ] && [ -f "$fx/evidence-$3.json" ]; then
  echo "$3" >>"$fx/evidence-reads.txt"
  cat "$fx/evidence-$3.json"
  exit 0
fi
exit 1

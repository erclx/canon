#!/usr/bin/env bash
# Fake gh for src/commands/pr/poll.test.ts. Records each call, then answers a
# REST read from the file under $FAKE_GH_DIR its path names: open.json for the
# open listing, pull-<n>.json, reviews-<n>.json, and comments-<n>.json. Each
# body carries an etag and answers 304 when If-None-Match names it, as GitHub
# does. A <file>.fail beside it fails that read, and any other call fails.
printf '%s\n' "$*" >>"$FAKE_GH_LOG"
[ "$1" = api ] || exit 1
path=''
for arg in "$@"; do
  case "$arg" in
  repos/*) path=$arg ;;
  esac
done
case "$path" in
'repos/{owner}/{repo}/pulls?state=open'*) name=open ;;
'repos/{owner}/{repo}/pulls/'*/reviews*)
  n=${path#'repos/{owner}/{repo}/pulls/'}
  name=reviews-${n%%/*}
  ;;
'repos/{owner}/{repo}/issues/'*/comments*)
  n=${path#'repos/{owner}/{repo}/issues/'}
  name=comments-${n%%/*}
  ;;
'repos/{owner}/{repo}/pulls/'*) name=pull-${path#'repos/{owner}/{repo}/pulls/'} ;;
*) exit 1 ;;
esac
file="$FAKE_GH_DIR/$name.json"
if [ -f "$file.fail" ]; then
  echo 'gh: Server Error (HTTP 500)' >&2
  exit 1
fi
[ -f "$file" ] || exit 1
body=$(cat "$file")
case "$path" in
*'page='[2-9]*) body='[]' ;;
esac
etag="\"$(printf '%s' "$body" | cksum | cut -d' ' -f1)\""
case "$*" in
*"If-None-Match: $etag"*)
  printf 'HTTP/2.0 304 Not Modified\nEtag: %s\r\n\r\n' "$etag"
  echo 'gh: HTTP 304' >&2
  exit 1
  ;;
*' -i '*)
  printf 'HTTP/2.0 200 OK\nEtag: %s\r\n\r\n%s' "$etag" "$body"
  ;;
*)
  printf '%s' "$body"
  ;;
esac

#!/usr/bin/env bash
# Records each call, then answers as GitHub does for one resource that never changes.
printf '%s\n' "$*" >>"$FAKE_GH_LOG"
case "$*" in
*'If-None-Match: "e1"'*)
  printf 'HTTP/2.0 304 Not Modified\nEtag: "e1"\r\n\r\n'
  echo 'gh: HTTP 304' >&2
  exit 1
  ;;
*' -i '*)
  printf 'HTTP/2.0 200 OK\nEtag: "e1"\r\n\r\n%s' "$FAKE_GH_BODY"
  ;;
*)
  printf '%s' "$FAKE_GH_BODY"
  ;;
esac

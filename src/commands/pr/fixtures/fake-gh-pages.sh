#!/usr/bin/env bash
# Records each call, then answers a paged listing from $FAKE_GH_PAGES/page-<k>.json
# as GitHub does: an etag per page body, a 304 when If-None-Match names it, and
# `[]` past the last page. A page-<k>.fail file fails that page.
printf '%s\n' "$*" >>"$FAKE_GH_LOG"
case "$*" in
*' -X '* | *' -f '*)
  echo '{}'
  exit 0
  ;;
esac
page=$(printf '%s' "$*" | sed -n 's/.*[?&]page=\([0-9][0-9]*\).*/\1/p')
file="$FAKE_GH_PAGES/page-${page:-1}.json"
if [ -f "$FAKE_GH_PAGES/page-${page:-1}.fail" ]; then
  echo 'gh: Server Error (HTTP 500)' >&2
  exit 1
fi
body='[]'
[ -f "$file" ] && body=$(cat "$file")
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

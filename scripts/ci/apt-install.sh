#!/usr/bin/env bash
# Installs apt packages on a hosted runner, past a slow mirror or an empty Ubuntu sources file.
# Usage: apt-install.sh <package>... Exits 2 when no package is named.
set -euo pipefail

if [ $# -eq 0 ]; then
  echo "Usage: apt-install.sh <package>..." >&2
  exit 2
fi

here=$(cd "$(dirname "$0")" && pwd)
mirrors=${APT_MIRRORS_FILE:-/etc/apt/apt-mirrors.txt}
sources=${APT_SOURCES_FILE:-/etc/apt/sources.list.d/ubuntu.sources}
os_release=${OS_RELEASE_FILE:-/etc/os-release}
bound=${INSTALL_ATTEMPT_SECONDS:-90}
archive=https://archive.ubuntu.com/ubuntu/
# The retry already runs on archive.ubuntu.com, so a third attempt has no other mirror
attempts=2

# Some AWS runners boot with a 0-byte file, so apt knows no Ubuntu package and a
# retry alone fails the same way. See actions/runner-images#15501.
if [ ! -s "$sources" ]; then
  echo "${sources} is empty, so writing the Ubuntu sources."
  uri=$archive
  if [ -s "$mirrors" ]; then uri="mirror+file:${mirrors}"; fi
  codename=$(sed -n 's/^VERSION_CODENAME=//p' "$os_release")
  sudo tee "$sources" >/dev/null <<SOURCES
Types: deb
URIs: ${uri}
Suites: ${codename} ${codename}-updates ${codename}-backports ${codename}-security
Components: main universe restricted multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
SOURCES
fi

bash "$here/prefer-archive-mirror.sh"

status=0
for attempt in $(seq 1 "$attempts"); do
  if [ "$attempt" -gt 1 ]; then
    # A killed attempt can leave a child holding the lock or a package half unpacked
    sudo pkill -KILL -x 'apt-get|dpkg' || true
    sudo dpkg --configure -a || echo "dpkg --configure -a failed before attempt ${attempt}" >&2
    bash "$here/prefer-archive-mirror.sh" --drop-first
  fi

  # timeout runs under sudo, since a signal from the runner user never reaches root's apt-get
  status=0
  sudo timeout --kill-after=10 "$bound" bash -c '
    apt-get update -o Acquire::Retries=3 &&
      apt-get install -y --no-install-recommends -o Acquire::Retries=3 "$@"
  ' apt-install "$@" || status=$?
  if [ "$status" -eq 0 ]; then
    exit 0
  fi

  reason="failed with exit ${status}"
  if [ "$status" -eq 124 ] || [ "$status" -eq 137 ]; then reason="timed out after ${bound}s"; fi
  echo "attempt ${attempt}/${attempts} ${reason}" >&2
done

mirror=$(awk 'NF { print $1; exit }' "$mirrors" 2>/dev/null || true)
echo "::error::Could not install $* from ${mirror:-$archive}. The last of ${attempts} attempts ${reason}."
exit "$status"

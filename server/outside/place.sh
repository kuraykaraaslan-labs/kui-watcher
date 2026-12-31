#!/bin/bash
# Installs the second place of kui-watcher on another server, or brings it up to date. As root, with these files in one folder:
# place.sh, kui-watcher-place.service and kui-watcher-place.mjs, which `npm run build:place` writes to dist/.
#
#   bash place.sh settings       `settings` has lines like PANEL_URL='https://watcher.example.com' and PLACE_TOKEN='...'
#   bash place.sh                a newer version, with the settings that are there
#   bash place.sh --remove
#
# It brings its own Node, has a user of its own and opens no port.
set -euo pipefail
umask 022
NODE=24.24.0
NODE_SHA256_x64=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
HERE=$(cd "$(dirname "$0")" && pwd)
PLACE=/opt/kui-watcher-place ENV=/etc/kui-watcher-place/env UNIT=/etc/systemd/system/kui-watcher-place.service
say() { echo "==> $*"; }
fail() { echo "place: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail 'run this as root'
[ -d /run/systemd/system ] || fail 'this machine does not use systemd'

if [ "${1:-}" = --remove ]; then
  systemctl disable -q --now kui-watcher-place.service 2>/dev/null || true
  # Written out in full: nothing here may ever depend on a variable.
  rm -f /etc/systemd/system/kui-watcher-place.service
  rm -rf /opt/kui-watcher-place /etc/kui-watcher-place
  systemctl daemon-reload
  if getent passwd kui-watcher-place >/dev/null; then userdel kui-watcher-place; fi
  say 'the place is gone. Remove it in the panel too'
  exit 0
fi

[ "$(uname -m)" = x86_64 ] || fail 'only x86_64 is supported so far'
for name in kui-watcher-place.service kui-watcher-place.mjs; do [ -s "$HERE/$name" ] || fail "$name is missing beside this script"; done
[ -n "${1:-}" ] || [ -s "$ENV" ] || fail 'the settings are missing: PANEL_URL and PLACE_TOKEN, as the panel shows them for a new place'

getent passwd kui-watcher-place >/dev/null || { useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin kui-watcher-place; say 'user kui-watcher-place'; }
install -d -m 755 "$PLACE"
install -d -m 700 /etc/kui-watcher-place
if [ -n "${1:-}" ]; then
  if grep -qvE "^([A-Z][A-Z0-9_]*='[^']*'|[[:space:]]*(#.*)?)$" "$1"; then fail "a line in $1 is not NAME='value'"; fi
  install -m 600 "$1" "$ENV"
fi
if [ "$("$PLACE/node/bin/node" -v 2>/dev/null)" != "v$NODE" ]; then
  say "Node $NODE"
  TEMP=$(mktemp -d); trap 'rm -rf "${TEMP:?}"' EXIT
  curl -fsSL --retry 3 -o "$TEMP/node.tar.xz" "https://nodejs.org/dist/v$NODE/node-v$NODE-linux-x64.tar.xz"
  echo "$NODE_SHA256_x64  $TEMP/node.tar.xz" | sha256sum --check --quiet || fail 'Node is not the expected file'
  rm -rf "${PLACE:?}/node.new"; mkdir "$PLACE/node.new"
  tar -C "$PLACE/node.new" --strip-components=1 --no-same-owner -xJf "$TEMP/node.tar.xz"
  rm -rf "${PLACE:?}/node"; mv -T "$PLACE/node.new" "$PLACE/node"
fi
install -m 644 "$HERE/kui-watcher-place.mjs" "$PLACE/kui-watcher-place.mjs"
install -m 644 "$HERE/kui-watcher-place.service" "$UNIT"
systemctl daemon-reload
systemctl enable -q kui-watcher-place
SINCE=$(date +%s)
systemctl restart kui-watcher-place
# It says so with its first answer from the panel.
for ((i = 0; i < 60; i++)); do
  if journalctl -q -u kui-watcher-place --since "@$SINCE" -o cat 2>/dev/null | grep -q 'The panel answers'; then say 'it works, and the panel answers'; exit 0; fi
  sleep 1
done
journalctl -q -u kui-watcher-place --since "@$SINCE" -o cat | tail -5
fail 'the panel does not answer it yet'

#!/bin/bash
# Builds a version on this computer, for a server with too little memory to do it itself:
#
#   server/pack.sh [folder]      writes kui-watcher-<commit>-built.tar.gz there
#
# It is installed like the usual archive. This computer needs Linux on x86_64 and Node 24. Only what is committed goes in.
set -euo pipefail
[ "$(uname -sm)" = 'Linux x86_64' ] || { echo 'pack: only on Linux x86_64' >&2; exit 1; }
[[ $(node -v) == v24.* ]] || { echo 'pack: it needs Node 24' >&2; exit 1; }
TO=$(cd "${1:-.}" && pwd)
cd "$(dirname "$0")/.."
VERSION=$(git rev-parse --short=12 HEAD)
TEMP=$(mktemp -d); trap 'rm -rf "${TEMP:?}"' EXIT
git archive --prefix="$VERSION/" HEAD | tar -C "$TEMP" -xf -
cd "$TEMP/$VERSION"
export NEXT_TELEMETRY_DISABLED=1
npm ci --no-audit --no-fund
npm run build
rm -rf .next/cache
touch .built
tar -C "$TEMP" --owner=0 --group=0 -czf "$TO/kui-watcher-$VERSION-built.tar.gz" "$VERSION"
echo "==> $TO/kui-watcher-$VERSION-built.tar.gz"

#!/bin/bash
# kui-watcher-run [--version <commit>] <command>...: runs a command of kui-watcher as its user and with its settings, for example
#   kui-watcher-run npm run migration:show
set -euo pipefail
FOLDER=/opt/kui-watcher/app
if [ "${1:-}" = --version ]; then FOLDER=/opt/kui-watcher/versions/$2; shift 2; fi
[ $# -gt 0 ] || { sed -n 2,3p "$0"; exit 1; }
if [ -t 0 ] && [ -t 1 ]; then WAY=--pty; else WAY=--pipe; fi
exec systemd-run --quiet --wait --collect "$WAY" -p User=kui-watcher -p Group=kui-watcher -p "WorkingDirectory=$(realpath "$FOLDER")" -p PrivateTmp=yes \
  -p EnvironmentFile=/etc/kui-watcher/env -E HOME=/tmp -E NPM_CONFIG_UPDATE_NOTIFIER=false -E PATH=/opt/kui-watcher/node/bin:/usr/bin:/bin -- /usr/bin/env "$@"

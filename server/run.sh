#!/bin/bash
# kui-watcher-run [--version <commit>] <command>...: runs a command of kui-watcher as its user and with its settings, for example
#   kui-watcher-run npm run migration:show
# Not through `systemd-run --wait`: on a busy machine that can miss the end of the command and then waits for ever.
set -euo pipefail
FOLDER=/opt/kui-watcher/app
if [ "${1:-}" = --version ]; then FOLDER=/opt/kui-watcher/versions/$2; shift 2; fi
[ $# -gt 0 ] || { sed -n 2,3p "$0"; exit 1; }
OWN=$(mktemp -d /tmp/kui-watcher-run.XXXXXXXX); trap 'rm -rf "${OWN:?}"' EXIT
chown kui-watcher:kui-watcher "$OWN"
cd "$(realpath "$FOLDER")"
# In a session of its own, so that it cannot type into the terminal of whoever calls.
# Only its own settings, nothing of whoever calls. They go through the environment, because everybody can read arguments.
env -i HOME="$OWN" TMPDIR="$OWN" TERM="${TERM:-dumb}" LANG=C.UTF-8 NPM_CONFIG_UPDATE_NOTIFIER=false PATH=/opt/kui-watcher/node/bin:/usr/sbin:/usr/bin:/sbin:/bin \
  bash -c 'set -a; . /etc/kui-watcher/env; set +a; exec setsid --wait setpriv --reuid=kui-watcher --regid=kui-watcher --init-groups --no-new-privs --inh-caps=-all -- "$@"' run "$@"

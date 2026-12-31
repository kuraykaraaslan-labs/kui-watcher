#!/bin/bash
# kui-watcher-backup [name]: the database and the settings, into /var/backups/kui-watcher/<time>. Every night by a timer.
# Not in it: the single checks of the last 14 days, which would be most of it. It holds every secret: treat it like one.
set -euo pipefail
umask 077
SETTINGS=${SETTINGS:-/etc/kui-watcher} PLACE=${PLACE:-/var/backups/kui-watcher} APP=${APP:-/opt/kui-watcher/app}
KEEP=7
WHEN=$(date -u +%Y%m%dT%H%M%SZ)
NEW=$PLACE/.new
exec 9>"$PLACE/.lock"; flock 9
rm -rf "$NEW"; mkdir -p "$NEW/settings"
# In the environment, never as an argument, because everybody on the machine can read those.
PGDATABASE=$(. "$SETTINGS/env"; printf %s "$DATABASE_URL")
[[ $PGDATABASE =~ ^postgres(ql)?://([^:/@]+)(:([^@]*))?@([^:/]+):?([0-9]*)/([^?]+) ]] || { echo 'backup: DATABASE_URL is not understood' >&2; exit 1; }
export PGUSER=${BASH_REMATCH[2]} PGPASSWORD=${BASH_REMATCH[4]} PGHOST=${BASH_REMATCH[5]} PGPORT=${BASH_REMATCH[6]:-5432} PGDATABASE=${BASH_REMATCH[7]}
pg_dump --format=custom --no-owner --exclude-table-data='check_2*' > "$NEW/database.dump"
cp "$SETTINGS"/env "$SETTINGS"/fetcher.env "$NEW/settings/"
readlink "$APP" | xargs -r basename > "$NEW/version"
mv -T "$NEW" "$PLACE/$WHEN${1:+-$1}"
ls -1d "$PLACE"/2* | head -n -$KEEP | xargs -rd '\n' rm -rf
echo "Backup: $PLACE/$WHEN${1:+-$1} ($(du -sh "$PLACE/$WHEN${1:+-$1}" | cut -f1))"

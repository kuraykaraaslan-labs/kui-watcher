#!/bin/bash
# kui-watcher-restore <folder of kui-watcher-backup> --replace-everything: for a machine that install.sh has just set up.
# The sites, incidents and settings that it holds now are replaced. Its own database password stays.
set -euo pipefail
umask 077
FROM=$(realpath "${1:-}" 2>/dev/null) && [ -e "$FROM/database.dump" ] && [ "${2:-}" = --replace-everything ] || { sed -n 2,3p "$0"; exit 1; }
SETTINGS=${SETTINGS:-/etc/kui-watcher} CONTROL=${CONTROL:-systemctl}
SERVICES=(kui-watcher-web kui-watcher-worker kui-watcher-fetcher)
DATABASE_URL=$(. "$SETTINGS/env"; printf %s "$DATABASE_URL")
[[ $DATABASE_URL =~ ^postgres(ql)?://([^:/@]+)(:([^@]*))?@([^:/]+):?([0-9]*)/([^?]+) ]] || { echo 'restore: DATABASE_URL is not understood' >&2; exit 1; }
export PGUSER=${BASH_REMATCH[2]} PGPASSWORD=${BASH_REMATCH[4]} PGHOST=${BASH_REMATCH[5]} PGPORT=${BASH_REMATCH[6]:-5432} PGDATABASE=${BASH_REMATCH[7]}
# Looked at before anything is taken away.
pg_restore --list "$FROM/database.dump" >/dev/null
$CONTROL stop "${SERVICES[@]}"
{
  echo 'SET client_min_messages = warning; BEGIN; DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
  pg_restore --no-owner --no-privileges --file=- "$FROM/database.dump" | grep -vE '^(CREATE SCHEMA public|COMMENT ON SCHEMA public)'
  echo 'COMMIT;'
} | psql -qX -v ON_ERROR_STOP=1 >/dev/null
# The keys must be those that the stored secrets were encrypted with.
{ grep -v '^DATABASE_URL=' "$FROM/settings/env"; echo "DATABASE_URL='$DATABASE_URL'"; } > "$SETTINGS/env.new"
mv "$SETTINGS/env.new" "$SETTINGS/env"
cat "$FROM/settings/fetcher.env" > "$SETTINGS/fetcher.env"
$CONTROL restart kui-watcher-firewall "${SERVICES[@]}"
echo "Restored from $FROM. Its version was $(cat "$FROM/version"). If this one is newer, run install.sh again: it brings the database up to date."

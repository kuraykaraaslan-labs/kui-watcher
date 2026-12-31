#!/bin/bash
# kui-watcher-restore <folder of kui-watcher-backup> --replace-everything: for a machine that install.sh has just set up.
# The sites, incidents and settings that it holds now are replaced. Its own database password stays.
set -euo pipefail
umask 077
# Percent signs stand for letters in an address, and the way is as well guarded here as in the panel, which asks for the right certificate.
decode() { local text=${1//\\/\\\\}; printf %b "${text//%/\\x}"; }
secure() {
  local part parts
  IFS='&' read -ra parts <<< "$1"
  for part in "${parts[@]}"; do
    case $part in
      sslmode=disable) export PGSSLMODE=disable ;;
      sslmode=no-verify) export PGSSLMODE=require ;;
      sslmode=*) export PGSSLMODE=verify-full PGSSLROOTCERT=${PGSSLROOTCERT:-/etc/ssl/certs/ca-certificates.crt} ;;
      sslrootcert=*) PGSSLROOTCERT=$(decode "${part#*=}"); export PGSSLROOTCERT ;;
      sslcert=*) PGSSLCERT=$(decode "${part#*=}"); export PGSSLCERT ;;
      sslkey=*) PGSSLKEY=$(decode "${part#*=}"); export PGSSLKEY ;;
      *) echo "DATABASE_URL: ${part%%=*} is not known here" >&2; exit 1 ;;
    esac
  done
}
FROM=$(realpath "${1:-}" 2>/dev/null) && [ -e "$FROM/database.dump" ] && [ "${2:-}" = --replace-everything ] || { sed -n 2,3p "$0"; exit 1; }
SETTINGS=${SETTINGS:-/etc/kui-watcher} CONTROL=${CONTROL:-systemctl}
SERVICES=(kui-watcher-web kui-watcher-worker kui-watcher-fetcher)
DATABASE_URL=$(. "$SETTINGS/env"; printf %s "$DATABASE_URL")
[[ $DATABASE_URL =~ ^postgres(ql)?://([^:/@]+)(:([^@]*))?@([^:/]+):?([0-9]*)/([^?]+)(\?(.*))?$ ]] || { echo 'restore: DATABASE_URL is not understood' >&2; exit 1; }
MORE=${BASH_REMATCH[9]}
export PGUSER=${BASH_REMATCH[2]} PGPASSWORD=${BASH_REMATCH[4]} PGHOST=${BASH_REMATCH[5]} PGPORT=${BASH_REMATCH[6]:-5432} PGDATABASE=${BASH_REMATCH[7]}
PGUSER=$(decode "$PGUSER") PGPASSWORD=$(decode "$PGPASSWORD")
secure "$MORE"
# A backup may come from another machine, and a script for psql can start programs. So it is read by somebody who may do nothing here.
asked() { if [ "$(id -u)" = 0 ]; then (cd / && setpriv --reuid=kui-watcher --regid=kui-watcher --clear-groups --no-new-privs --inh-caps=-all -- "$@"); else "$@"; fi; }
# Looked at before anything is taken away.
asked pg_restore --list < "$FROM/database.dump" >/dev/null
$CONTROL stop "${SERVICES[@]}"
{
  echo 'SET client_min_messages = warning; BEGIN; DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
  asked pg_restore --no-owner --no-privileges --file=- < "$FROM/database.dump" | grep -vE '^(CREATE SCHEMA public|COMMENT ON SCHEMA public)'
  # Who was signed out since then stays signed out.
  echo "UPDATE public.user_session SET \"sessionStatus\" = 'REVOKED' WHERE \"sessionStatus\" = 'ACTIVE'; COMMIT;"
} | asked psql -qX -v ON_ERROR_STOP=1 >/dev/null
# The keys must be those that the stored secrets were encrypted with.
{ grep -v '^DATABASE_URL=' "$FROM/settings/env"; echo "DATABASE_URL='$DATABASE_URL'"; } > "$SETTINGS/env.new"
mv "$SETTINGS/env.new" "$SETTINGS/env"
cat "$FROM/settings/fetcher.env" > "$SETTINGS/fetcher.env"
$CONTROL restart kui-watcher-firewall "${SERVICES[@]}"
echo "Restored from $FROM. Its version was $(cat "$FROM/version"). If this one is newer, run install.sh again: it brings the database up to date."
echo 'Everybody has to sign in again. Keys, roles, and tokens of servers and places that were taken away since that backup are back: look through them under Settings and Servers.'

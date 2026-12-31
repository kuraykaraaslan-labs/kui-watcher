#!/bin/bash
# Installs or updates kui-watcher on a Debian or Ubuntu with systemd, as root. Running it again changes nothing.
#
#   server/install.sh [settings]
#
# It lies in an unpacked archive of the repository whose folder is named after the commit; docs/INSTALL.md shows how.
# `settings` is a file with NAME='value' lines; a line only counts while /etc/kui-watcher/env does not have that name yet.
#
# Other things may run on this machine. So it brings its own Node, keeps to its own folders, users and database, changes no
# firewall rule that is not its own, and opens no port to the outside: the panel listens on 127.0.0.1.
set -euo pipefail
umask 022

NODE=24.24.0
NODE_SHA256_x64=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
SOURCE=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(basename "$SOURCE")
SETTINGS=${1:-}
HOME_DIR=/opt/kui-watcher
VERSIONS=$HOME_DIR/versions
APP=$HOME_DIR/app
ENV=/etc/kui-watcher/env
FETCHER_ENV=/etc/kui-watcher/fetcher.env
export DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8

say() { echo "==> $*"; }
fail() { echo "install: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail 'run this as root'
[ -d /run/systemd/system ] || fail 'this machine does not use systemd'
[ "$(uname -m)" = x86_64 ] || fail 'only x86_64 is supported so far'
[[ $VERSION =~ ^[0-9a-f]{12}$ ]] || fail "the folder must be named after the commit (12 characters), not $VERSION"
exec 9>/run/kui-watcher-install.lock; flock -n 9 || fail 'another installation is running'

TEMP=$(mktemp -d); trap 'rm -rf "$TEMP"' EXIT
CHANGED=' '
# put <file or -> <place> <mode> <owner:group> <what must be restarted>...: writes only what differs
put() {
  local from=$1 to=$2 mode=$3 owner=$4; shift 4
  if [ "$from" = - ]; then cat > "$TEMP/new"; from=$TEMP/new; fi
  if ! cmp -s "$from" "$to"; then
    install -m "$mode" -o "${owner%:*}" -g "${owner#*:}" "$from" "$to"
    say "written: $to"; CHANGED+="$* "
  fi
}
changed() { [[ $CHANGED == *" $1 "* ]]; }
folder() { install -d -m "$2" -o "${3%:*}" -g "${3#*:}" "$1"; }

# --- Programs. An existing PostgreSQL is used as it is.
PACKAGES=(ca-certificates curl xz-utils openssl nftables)
command -v pg_lsclusters >/dev/null || PACKAGES+=(postgresql)
missing=()
for package in "${PACKAGES[@]}"; do dpkg-query -W -f='${db:Status-Status}' "$package" 2>/dev/null | grep -qx installed || missing+=("$package"); done
if [ "${#missing[@]}" -gt 0 ]; then
  say "packages: ${missing[*]}"
  # On Debian and Ubuntu this package does not load any rules by itself.
  { apt-get -qq update && apt-get -qq install -y --no-install-recommends "${missing[@]}"; } >"$TEMP/apt.log" 2>&1 || { tail -20 "$TEMP/apt.log"; fail 'the packages could not be installed'; }
fi

# --- Users: one for the panel and the worker, one each for the processes that open the addresses of strangers
user() { getent passwd "$1" >/dev/null || { useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$1"; say "user $1"; }; }
user kui-watcher
user kui-watcher-fetch
user kui-watcher-browser
# And one that builds: programs of packages run there, and must not reach the processes of the panel.
user kui-watcher-build

# --- Folders
folder "$HOME_DIR" 755 root:root
folder "$VERSIONS" 755 root:root
folder /etc/kui-watcher 755 root:root
folder /var/backups/kui-watcher 700 root:root

if [ "$("$HOME_DIR/node/bin/node" -v 2>/dev/null)" != "v$NODE" ]; then
  say "Node $NODE"
  curl -fsSL --retry 3 -o "$TEMP/node.tar.xz" "https://nodejs.org/dist/v$NODE/node-v$NODE-linux-x64.tar.xz"
  echo "$NODE_SHA256_x64  $TEMP/node.tar.xz" | sha256sum --check --quiet || fail 'Node is not the expected file'
  rm -rf "$HOME_DIR/node.new"; mkdir "$HOME_DIR/node.new"
  tar -C "$HOME_DIR/node.new" --strip-components=1 --no-same-owner -xJf "$TEMP/node.tar.xz"
  rm -rf "$HOME_DIR/node"; mv -T "$HOME_DIR/node.new" "$HOME_DIR/node"
  CHANGED+='all '
fi

# --- Settings. Each one is written once and then belongs to the owner.
for file in "$ENV" "$FETCHER_ENV"; do [ -e "$file" ] || install -m 600 /dev/null "$file"; chmod 600 "$file"; done
setting() {
  local file=$ENV
  # What the fetcher may open is no business of the panel, and the secrets of the panel are none of the fetcher.
  [ "$1" != FETCHER_ALLOWED_TARGETS ] || file=$FETCHER_ENV
  grep -q "^$1=" "$file" || { [[ $2 != *\'* && $2 != *$'\n'* ]] || fail "$1 must not contain a quotation mark"; echo "$1='$2'" >> "$file"; say "setting $1"; CHANGED+='all '; }
}
value() { (set +u; . "$ENV"; printf %s "${!1}"); }
secret() { openssl rand -hex 32; }
if [ -n "$SETTINGS" ]; then
  # It holds secrets, and lies there until the end.
  chmod go-rwx "$SETTINGS"
  while IFS= read -r line || [ -n "$line" ]; do
    if [[ $line =~ ^([A-Z][A-Z0-9_]*)=\'([^\']*)\'$ ]]; then setting "${BASH_REMATCH[1]}" "${BASH_REMATCH[2]}"
    elif [[ ! $line =~ ^[[:space:]]*(#.*)?$ ]]; then fail "a line in $SETTINGS is not NAME='value'"; fi
  done < "$SETTINGS"
fi
setting NODE_ENV production
setting PORT 3500
# A PostgreSQL that is there but switched off was switched off by somebody. It stays so, and this one gets a cluster of its own beside it.
DB_PORT=5432
if ! grep -q '^DATABASE_URL=' "$ENV" && ! systemctl is-enabled -q postgresql && [ -n "$(pg_lsclusters -h)" ] && ! pg_lsclusters -h | awk '{print $4}' | grep -q '^online'; then
  if ! pg_lsclusters -h | awk '{print $2}' | grep -qx kui_watcher; then
    pg_createcluster -o shared_buffers=64MB -o max_connections=60 "$(pg_lsclusters -h | awk '{print $1}' | sort -V | tail -1)" kui_watcher >/dev/null; say 'a PostgreSQL cluster of its own'
  fi
  DB_PORT=$(pg_lsclusters -h | awk '$2 == "kui_watcher" {print $3; exit}')
fi
setting DATABASE_URL "postgresql://kui_watcher:$(secret)@127.0.0.1:$DB_PORT/kui_watcher"
setting ACCESS_TOKEN_SECRET "$(secret)"
setting SETTINGS_ENCRYPTION_KEY "$(secret)"
setting FETCHER_SOCKET /run/kui-watcher/fetcher.sock
setting FETCHER_ALLOWED_TARGETS ''
[ -n "$(value PANEL_URL)" ] || fail "PANEL_URL is missing. Write it into a settings file: PANEL_URL='https://watcher.example.com'"
grep -q '^FETCHER_SOCKET=' "$FETCHER_ENV" || grep '^FETCHER_SOCKET=' "$ENV" >> "$FETCHER_ENV"

# --- The database, if it is the one of this machine
DATABASE=$(value DATABASE_URL)
if [[ $DATABASE =~ ^postgres(ql)?://kui_watcher:([0-9a-f]{64})@127\.0\.0\.1:([0-9]+)/kui_watcher$ ]]; then
  PASSWORD=${BASH_REMATCH[2]} DB_PORT=${BASH_REMATCH[3]}
  sql() { (cd / && runuser -u postgres -- psql -qAtX -p "$DB_PORT" -v ON_ERROR_STOP=1 "$@"); }
  # Only the cluster that is meant; "postgresql" would start all of them.
  DB_UNIT=$(pg_lsclusters -h | awk -v port="$DB_PORT" '$3 == port {print "postgresql@" $1 "-" $2 ".service"; exit}'); DB_UNIT=${DB_UNIT:-postgresql.service}
  systemctl start "$DB_UNIT"
  systemctl is-enabled -q postgresql || systemctl enable -q "$DB_UNIT"
  for name in worker web backup; do folder "/etc/systemd/system/kui-watcher-$name.service.d" 755 root:root; put - "/etc/systemd/system/kui-watcher-$name.service.d/database.conf" 644 root:root units < <(printf '[Unit]\nAfter=%s\nWants=%s\n' "$DB_UNIT" "$DB_UNIT"); done
  for ((i = 0; ; i++)); do sql -c 'SELECT 1' >/dev/null 2>&1 && break; [ "$i" -lt 30 ] || fail "PostgreSQL does not answer on port $DB_PORT"; sleep 1; done
  [ -n "$(sql -c "SELECT 1 FROM pg_roles WHERE rolname = 'kui_watcher'")" ] || { sql -c 'CREATE ROLE kui_watcher LOGIN NOSUPERUSER'; say 'role kui_watcher'; }
  # On standard input, never as an argument, because everybody on the machine can read those.
  PGPASSWORD=$PASSWORD psql -qAtX -h 127.0.0.1 -p "$DB_PORT" -U kui_watcher -d postgres -c 'SELECT 1' >/dev/null 2>&1 || echo "ALTER ROLE kui_watcher PASSWORD '$PASSWORD';" | sql
  [ -n "$(sql -c "SELECT 1 FROM pg_database WHERE datname = 'kui_watcher'")" ] || { sql -c "CREATE DATABASE kui_watcher OWNER kui_watcher TEMPLATE template0 ENCODING 'UTF8'"; sql -c 'REVOKE ALL ON DATABASE kui_watcher FROM PUBLIC'; say 'database kui_watcher'; }
fi

# --- Commands and units
for name in run back backup restore firewall browser; do put "$SOURCE/server/$name.sh" "/usr/local/sbin/kui-watcher-$name" 755 root:root "$name"; done
for name in kui-watcher.slice kui-watcher-{firewall,fetcher,worker,web,browser,backup}.service kui-watcher-backup.timer; do put "$SOURCE/server/etc/$name" "/etc/systemd/system/$name" 644 root:root units all; done
# "nftables.service" empties all rules when it starts or reads them again, also when it is started for the first time after ours.
folder /etc/systemd/system/nftables.service.d 755 root:root
put - /etc/systemd/system/nftables.service.d/kui-watcher.conf 644 root:root units < <(printf '[Service]\nExecStartPost=-%s up\nExecReload=-%s up\n' /usr/local/sbin/kui-watcher-firewall{,})
if changed units; then systemctl daemon-reload; fi

# --- The version. It is built inside the limits of the slice, so that a small machine goes on with its other work.
if [ ! -e "$VERSIONS/$VERSION/.installed" ]; then
  if [ -e "$SOURCE/.built" ]; then say "copying $VERSION"; else say "building $VERSION"; fi
  rm -rf "${VERSIONS:?}/$VERSION"
  cp -r --no-preserve=ownership "$SOURCE" "$VERSIONS/$VERSION"
  chown -R kui-watcher-build:kui-watcher-build "$VERSIONS/$VERSION"
  # Through env, because systemd looks for a program in its own PATH and not in the one given here. Asked for its end again and
  # again, because `systemd-run --wait` can miss it on a busy machine and then waits for ever.
  build() {
    local unit=kui-watcher-build.service
    systemctl reset-failed "$unit" 2>/dev/null || true
    : > "$TEMP/build.log"
    systemd-run --quiet --unit="$unit" -p RemainAfterExit=yes -p "StandardOutput=append:$TEMP/build.log" -p "StandardError=append:$TEMP/build.log" -p User=kui-watcher-build -p Group=kui-watcher-build -p "WorkingDirectory=$VERSIONS/$VERSION" -p InaccessiblePaths=/etc/kui-watcher \
      -p NoNewPrivileges=yes -p PrivateTmp=yes -p Nice=10 -p MemoryMax=3500M -E HOME=/tmp -E NEXT_TELEMETRY_DISABLED=1 -E NPM_CONFIG_UPDATE_NOTIFIER=false -E "PATH=$HOME_DIR/node/bin:/usr/bin:/bin" -- /usr/bin/env "$@"
    while [ "$(systemctl show -p SubState --value "$unit")" = running ]; do sleep 1; done
    if [ "$(systemctl show -p SubState --value "$unit")" != exited ]; then tail -40 "$TEMP/build.log"; systemctl reset-failed "$unit" 2>/dev/null || true; fail "failed: $*"; fi
    systemctl stop "$unit"
  }
  # One from pack.sh was built on another computer.
  [ -e "$SOURCE/.built" ] || { build npm ci --no-audit --no-fund; build npm run build; }
  # From now on it can only read itself.
  chown -R -h root:root "$VERSIONS/$VERSION"
  chmod -R u-s,g-s,go-w "$VERSIONS/$VERSION"
  touch "$VERSIONS/$VERSION/.installed"
fi

# --- Switch
SERVICES=(kui-watcher-fetcher kui-watcher-worker kui-watcher-web)
BEFORE=$(readlink "$APP" 2>/dev/null || true)
if [ "$BEFORE" != "$VERSIONS/$VERSION" ]; then
  [ -z "$BEFORE" ] || kui-watcher-backup before-update
  kui-watcher-run --version "$VERSION" npm run migration:run >"$TEMP/migrate.log" 2>&1 || { tail -20 "$TEMP/migrate.log"; fail 'the database could not be brought up to date; the version before goes on running'; }
  [ -z "$BEFORE" ] || basename "$BEFORE" > "$HOME_DIR/before"
  ln -sfn "$VERSIONS/$VERSION" "$APP.new"; mv -T "$APP.new" "$APP"
  say "now $VERSION"; CHANGED+='all '
else
  # Nothing to do, unless a way back was cut off half way.
  kui-watcher-run npm run migration:run >"$TEMP/migrate.log" 2>&1 || { tail -20 "$TEMP/migrate.log"; fail 'the database could not be brought up to date'; }
fi
systemctl enable -q kui-watcher-firewall "${SERVICES[@]}"
systemctl enable -q --now kui-watcher-backup.timer
# The firewall comes before the process that needs it.
if changed all || changed firewall || ! systemctl is-active -q kui-watcher-firewall; then systemctl restart kui-watcher-firewall; fi
for name in "${SERVICES[@]}"; do
  if changed all || ! systemctl is-active -q "$name"; then systemctl restart "$name"; say "started: $name"; fi
done

# The browser is optional: "kui-watcher-browser on". A new version may need a newer one.
if systemctl is-enabled -q kui-watcher-browser 2>/dev/null && { changed all || changed browser; }; then kui-watcher-browser on || say 'the browser does not work; everything else goes on'; fi

# --- Does it work?
for ((i = 0; ; i++)); do
  health=$(curl -s -m 5 "http://127.0.0.1:$(value PORT)/api/health" || true)
  [[ $health != *'"status":"ok"'* ]] || break
  [ "$i" -lt 90 ] || fail "it is not well: ${health:-no answer}. See: journalctl -u 'kui-watcher-*'. The version before: kui-watcher-back"
  sleep 1
done
# The three newest versions stay, and always the present one and the one before.
for old in $(ls -1dt "$VERSIONS"/*/ | tail -n +4); do
  name=$(basename "$old"); [ "$name" = "$VERSION" ] || [ "$name" = "$(cat "$HOME_DIR/before" 2>/dev/null)" ] || rm -rf "$old"
done
say "$VERSION is running on 127.0.0.1:$(value PORT)"

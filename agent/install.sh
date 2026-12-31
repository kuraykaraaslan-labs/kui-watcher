#!/bin/bash
# Installs the agent of kui-watcher on this server, or brings it up to date. As root:
#
#   curl -fsSL https://watcher.example.com/api/agent/install | bash -s -- https://watcher.example.com -    asks for the token
#   curl -fsSL https://watcher.example.com/api/agent/install | bash -s -- https://watcher.example.com      a newer version, same token
#   curl -fsSL https://watcher.example.com/api/agent/install | bash -s -- --remove
#
# The agent has a user of its own, opens no port and takes no orders. A second part reads what only root may read; it has no
# way to the outside. What is sent: python3 /usr/local/lib/kui-watcher-agent/agent.py show
{
set -euo pipefail
umask 022
say() { echo "==> $*"; }
fail() { echo "install: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail 'run this as root'
[ -d /run/systemd/system ] || fail 'this machine does not use systemd'

if [ "${1:-}" = --remove ]; then
  systemctl disable -q --now kui-watcher-agent.service kui-watcher-agent-root.timer 2>/dev/null || true
  # Written out in full: nothing here may ever depend on a variable.
  rm -f /etc/systemd/system/kui-watcher-agent.service /etc/systemd/system/kui-watcher-agent-root.service /etc/systemd/system/kui-watcher-agent-root.timer
  rm -rf /usr/local/lib/kui-watcher-agent /etc/kui-watcher-agent /var/lib/kui-watcher-agent /run/kui-watcher-agent
  systemctl daemon-reload
  if getent passwd kui-watcher-agent >/dev/null; then userdel kui-watcher-agent; fi
  say 'the agent is gone. If you made a user for it in a database, that one is still there'
  exit 0
fi

PANEL=${1:-} TOKEN=${2:-}
# Typed in and not a part of the command, so that it stands neither in the list of processes nor in the history of the shell.
if [ "$TOKEN" = - ] || { [ -z "$TOKEN" ] && [ ! -e /etc/kui-watcher-agent/config.json ]; }; then
  TOKEN=
  { read -rsp 'Token of this server, as the panel shows it: ' TOKEN < /dev/tty && echo > /dev/tty; } 2>/dev/tty || fail 'there is no terminal to ask for the token'
fi
[[ $PANEL =~ ^https?://[A-Za-z0-9.:_-]+(/[A-Za-z0-9._/-]*)?$ ]] || fail 'the first word must be the address of the panel'
PANEL=${PANEL%/}
[ -z "$TOKEN" ] || [[ $TOKEN =~ ^[A-Za-z0-9_-]{43}$ ]] || fail 'the token must have 43 characters'
[ -n "$TOKEN" ] || [ -e /etc/kui-watcher-agent/config.json ] || fail 'the token is missing: make one in the panel, under Servers'
python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null || fail 'it needs Python 3.9 or newer: apt install python3'

TEMP=$(mktemp -d); trap 'rm -r "${TEMP:?}"' EXIT
get() { if command -v curl >/dev/null; then curl -fsSL --retry 3 -o "$2" "$1"; else wget -qO "$2" "$1"; fi; }
get "$PANEL/api/agent/program" "$TEMP/agent.py" || fail "$PANEL does not answer"
python3 -c 'import ast, sys; ast.parse(open(sys.argv[1], encoding="utf-8").read())' "$TEMP/agent.py" 2>/dev/null || fail 'what came is not the agent'

getent passwd kui-watcher-agent >/dev/null || { useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin kui-watcher-agent; say 'user kui-watcher-agent'; }
install -d -m 755 /usr/local/lib/kui-watcher-agent
install -m 755 "$TEMP/agent.py" /usr/local/lib/kui-watcher-agent/agent.py
install -d -m 750 -g kui-watcher-agent /etc/kui-watcher-agent
# Another token or address goes into the settings that are there; what the owner added stays.
TOKEN=$TOKEN PANEL=$PANEL python3 - <<'PYTHON'
import json, os
path = '/etc/kui-watcher-agent/config.json'
known = json.load(open(path)) if os.path.exists(path) else {}
known.update(panel=os.environ['PANEL'], **({'token': os.environ['TOKEN']} if os.environ['TOKEN'] else {}))
with os.fdopen(os.open(path + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o640), 'w') as file:
    json.dump(known, file, indent=2)
os.replace(path + '.new', path)
PYTHON
chgrp kui-watcher-agent /etc/kui-watcher-agent/config.json; chmod 640 /etc/kui-watcher-agent/config.json

cat > /etc/systemd/system/kui-watcher-agent.service <<'UNIT'
[Unit]
Description=Tells kui-watcher how this server is
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/bin/python3 -I /usr/local/lib/kui-watcher-agent/agent.py run
User=kui-watcher-agent
Restart=always
RestartSec=10
StateDirectory=kui-watcher-agent
Nice=10
MemoryMax=200M
CPUQuota=50%
TasksMax=50
NoNewPrivileges=yes
CapabilityBoundingSet=
ProtectSystem=strict
ProtectHome=read-only
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
RestrictNamespaces=yes
RestrictSUIDSGID=yes
RestrictRealtime=yes
LockPersonality=yes
SystemCallArchitectures=native

[Install]
WantedBy=multi-user.target
UNIT
cat > /etc/systemd/system/kui-watcher-agent-root.service <<'UNIT'
[Unit]
Description=Reads for the agent of kui-watcher what only root may read

[Service]
Type=oneshot
ExecStart=/usr/bin/python3 -I /usr/local/lib/kui-watcher-agent/agent.py root
Group=kui-watcher-agent
RuntimeDirectory=kui-watcher-agent
RuntimeDirectoryMode=0750
RuntimeDirectoryPreserve=yes
TimeoutStartSec=120
Nice=10
MemoryMax=200M
CPUQuota=50%
# No way to the outside: what root reads leaves only through the other part.
IPAddressDeny=any
IPAddressAllow=localhost
NoNewPrivileges=yes
CapabilityBoundingSet=CAP_NET_ADMIN CAP_NET_RAW CAP_SYS_PTRACE CAP_DAC_READ_SEARCH CAP_SYS_RAWIO CAP_SYS_ADMIN CAP_CHOWN
ProtectSystem=strict
ProtectHome=read-only
PrivateTmp=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6 AF_NETLINK
RestrictSUIDSGID=yes
RestrictRealtime=yes
LockPersonality=yes
UNIT
cat > /etc/systemd/system/kui-watcher-agent-root.timer <<'UNIT'
[Unit]
Description=Every minute: kui-watcher-agent-root

[Timer]
OnActiveSec=1
OnUnitActiveSec=60
AccuracySec=1

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable -q kui-watcher-agent.service kui-watcher-agent-root.timer
systemctl restart kui-watcher-agent-root.timer
systemctl start kui-watcher-agent-root.service || say 'the part for root did not work: journalctl -u kui-watcher-agent-root'
SINCE=$(date +%s)
systemctl restart kui-watcher-agent.service
for ((i = 0; i < 90; i++)); do
  if journalctl -q -u kui-watcher-agent.service --since "@$SINCE" -o cat 2>/dev/null | grep -q '^Reported'; then say "it reports to $PANEL"; exit 0; fi
  sleep 1
done
fail 'it does not report yet. See: journalctl -u kui-watcher-agent'
}

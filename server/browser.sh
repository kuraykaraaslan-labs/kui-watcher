#!/bin/bash
# kui-watcher-browser on|off: the browser for pages that only their scripts fill. Without it everything else works.
# It takes about 400 MB on the disk, and up to 900 MB of memory while a page is open. Running "on" again changes nothing.
set -euo pipefail
umask 022
HOME_DIR=/opt/kui-watcher APP=/opt/kui-watcher/app PLACE=/opt/kui-watcher/browser
SETTINGS=/etc/kui-watcher/browser.env ENV=/etc/kui-watcher/env PROFILE=/etc/apparmor.d/kui-watcher-browser SOCKET=/run/kui-watcher-browser/browser.sock
say() { echo "==> $*"; }
fail() { echo "kui-watcher-browser: $*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || fail 'run this as root'
[ -e "$APP/node_modules/playwright-core/cli.js" ] || fail 'install kui-watcher first'

case ${1:-} in
  on)
    tool() { PLAYWRIGHT_BROWSERS_PATH=$PLACE DEBIAN_FRONTEND=noninteractive "$HOME_DIR/node/bin/node" "$APP/node_modules/playwright-core/cli.js" "$@" chromium-headless-shell; }
    install -d -m 755 "$PLACE"
    say 'the browser and the libraries that it needs'
    log=$(mktemp); trap 'rm -f "$log"' EXIT
    { tool install-deps && tool install; } >"$log" 2>&1 || { tail -20 "$log"; fail 'it could not be installed'; }
    # The one that belongs to this version; an older one is taken away by the tool itself.
    program=$(ls -1dt "$PLACE"/chromium_headless_shell-*/*/{chrome-headless-shell,headless_shell} 2>/dev/null | head -1 || true)
    [ -x "$program" ] || fail 'the program was not found after its installation'
    # Newer Ubuntus let only named programs build the sandbox that keeps a page away from the machine.
    if [ -d /etc/apparmor.d/abi ] && [ -e /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]; then
      printf 'abi <abi/4.0>,\ninclude <tunables/global>\nprofile kui-watcher-browser %s/** flags=(unconfined) {\n  userns,\n}\n' "$PLACE" > "$PROFILE.new"
      if cmp -s "$PROFILE.new" "$PROFILE"; then rm "$PROFILE.new"; else mv "$PROFILE.new" "$PROFILE"; apparmor_parser -r "$PROFILE"; say "written: $PROFILE"; fi
    fi
    targets=$(. /etc/kui-watcher/fetcher.env; printf %s "${FETCHER_ALLOWED_TARGETS:-}")
    printf "BROWSER_PATH='%s'\nBROWSER_SOCKET='%s'\nBROWSER_PROXY_PORT='3599'\nFETCHER_ALLOWED_TARGETS='%s'\n" "$program" "$SOCKET" "$targets" > "$SETTINGS"
    chmod 600 "$SETTINGS"
    systemctl enable -q kui-watcher-browser
    systemctl restart kui-watcher-firewall kui-watcher-browser
    for ((i = 0; ; i++)); do [ ! -S "$SOCKET" ] || break; [ "$i" -lt 60 ] || fail "it does not start. See: journalctl -u kui-watcher-browser"; sleep 1; done
    if ! grep -qx "BROWSER_SOCKET='$SOCKET'" "$ENV"; then
      sed -i '/^BROWSER_SOCKET=/d' "$ENV"; echo "BROWSER_SOCKET='$SOCKET'" >> "$ENV"
      systemctl restart kui-watcher-worker kui-watcher-web
    fi
    say 'the browser is ready' ;;
  off)
    systemctl disable -q --now kui-watcher-browser
    sed -i '/^BROWSER_SOCKET=/d' "$ENV"
    systemctl restart kui-watcher-worker kui-watcher-web
    if [ -e "$PROFILE" ]; then apparmor_parser -R "$PROFILE" || true; rm -f "$PROFILE"; fi
    rm -rf "${PLACE:?}" "$SETTINGS"
    say 'the browser is gone' ;;
  *) sed -n 2,3p "$0"; exit 1 ;;
esac

#!/bin/bash
# kui-watcher-watchman: on a third machine, every minute by a timer. Asks kui-watcher how it is and writes when it is not well
# three times in a row, and once when it is again. kui-watcher cannot do that itself: when its machine is off, so is it.
#
#   /etc/kui-watcher-watchman/address    https://watcher.example.com/api/health
#   /etc/kui-watcher-watchman/smtp.curl  0600, options for curl: url, user, mail-from, mail-rcpt
# Best a mail server that is not on the machine of kui-watcher either.
set -euo pipefail
SETTINGS=${SETTINGS:-/etc/kui-watcher-watchman} STATE=${STATE_DIRECTORY:-/var/lib/kui-watcher-watchman} TIMES=${TIMES:-3}
REFERENCES=${REFERENCES:-https://www.google.com/generate_204 https://www.cloudflare.com/cdn-cgi/trace}
export LC_ALL=C
exec 9>"$STATE/lock"; flock -n 9 || exit 0
ADDRESS=$(grep -m1 '^http' "$SETTINGS/address")

answer=$(curl -s -m 20 -w '\n%{http_code} %{errormsg}' "$ADDRESS") || true
how=${answer##*$'\n'}
if [[ $how == 200\ * && $answer == *'"status":"ok"'* ]]; then problem=''
elif [[ $how == 503\ * ]]; then problem="It answers, but not all of it works: $(head -c 300 <<<"$answer" | tr -cd '[:print:]')"
elif [[ $how == 000* ]]; then
  # Perhaps this machine is the one without a network.
  reached=
  for reference in $REFERENCES; do curl -s -o /dev/null -m 10 "$reference" && reached=1 && break; done
  [ -n "$reached" ] || { echo 'No network here'; exit 0; }
  problem="No answer: ${how#000 }"
else problem="Wrong answer: ${how%% *}"; fi

# How often in a row, since when, and whether the owner knows.
count=0 since=$(date +%s) told=no
[ ! -s "$STATE/failing" ] || read -r count since told < "$STATE/failing"
tell() {
  local from to
  from=$(sed -nE 's/^mail-from *=? *"?([^"]*)"?/\1/p' "$SETTINGS/smtp.curl") to=$(sed -nE 's/^mail-rcpt *=? *"?([^"]*)"?/\1/p' "$SETTINGS/smtp.curl" | paste -sd,)
  printf 'From: Watchman of kui-watcher <%s>\nTo: %s\nSubject: %s\nDate: %s\nMessage-ID: <%s.%s@watchman.invalid>\nAuto-Submitted: auto-generated\nContent-Type: text/plain; charset=utf-8\n\n%s\n\n%s\n' \
    "$from" "$to" "$1" "$(date -R)" "$(date +%s)" "$$" "$2" "$ADDRESS" | sed 's/$/\r/' | curl -sS -m 40 --config "$SETTINGS/smtp.curl" --upload-file -
  echo "Mail sent: $1"
}
if [ -z "$problem" ]; then
  [ "$told" = no ] || tell 'kui-watcher is back' "It was away for $((($(date +%s) - since) / 60)) minutes. Nothing was watched in that time."
  rm -f "$STATE/failing"
  exit 0
fi
count=$((count + 1))
echo "$count $since $told" > "$STATE/failing"
# Only a mail that was sent counts as told; otherwise the next minute tries again.
if [ "$told" = no ] && [ "$count" -ge "$TIMES" ]; then tell 'kui-watcher does not work' "$problem"$'\n\nUntil it is back, nobody watches your sites.'; echo "$count $since yes" > "$STATE/failing"; fi

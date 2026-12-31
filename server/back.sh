#!/bin/bash
# kui-watcher-back: returns to the version that ran before the last update. What only the newer one stored is lost, but is in
# the backup that is made first.
set -euo pipefail
HERE=/opt/kui-watcher
NOW=$(basename "$(readlink $HERE/app)")
BEFORE=$(cat $HERE/before 2>/dev/null) || { echo 'There is no version before this one' >&2; exit 1; }
[ "$BEFORE" != "$NOW" ] && [ -e "$HERE/versions/$BEFORE/.installed" ] || { echo "$BEFORE is not installed any more, or runs already" >&2; exit 1; }
kui-watcher-backup before-back
# If it fails half way, the present version goes on instead of nothing.
stay() {
  echo "It did not work, so $NOW goes on. The backup from before is in /var/backups/kui-watcher" >&2
  kui-watcher-run --version "$NOW" npm run migration:run >/dev/null || echo 'Its database could not be brought back either: use the backup' >&2
  systemctl start kui-watcher-worker kui-watcher-web
}
trap stay ERR
systemctl stop kui-watcher-web kui-watcher-worker
# The older version does not know the newer tables; the newer one knows how to take them back.
for file in "$HERE/versions/$NOW"/migrations/*.ts; do
  [ -e "$HERE/versions/$BEFORE/migrations/$(basename "$file")" ] || kui-watcher-run --version "$NOW" npm run migration:revert >/dev/null
done
trap - ERR
ln -sfn "$HERE/versions/$BEFORE" $HERE/app.new; mv -T $HERE/app.new $HERE/app
echo "$NOW" > $HERE/before
systemctl restart kui-watcher-fetcher kui-watcher-worker kui-watcher-web
echo "Now $BEFORE. To go forward again, install $NOW again: it is still built."

#!/bin/sh
# Downloads new data and checks it. cron runs it, see crontab. Options go to the download job, such as --force.
set -u
cd "$(dirname "$0")"
exec 9>"${LOCK:-/tmp/thestatsmerchant-update.lock}"
flock -n 9 || { echo "An update is already running"; exit 0; }
echo "== $(date -Is) update $*"
docker compose run --rm -T job python -m nbastats.update "$@"
updated=$?
docker compose run --rm -T job python -m nbastats.validate
checked=$?
echo "== $(date -Is) finished: update $updated, checks $checked"
[ "$updated" -eq 0 ] && [ "$checked" -eq 0 ]

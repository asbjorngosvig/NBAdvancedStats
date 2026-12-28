#!/bin/sh
# Puts the newest main online:  deploy/deploy.sh
# If the build fails, the running version stays.
set -eu
cd "$(dirname "$0")"
git pull --ff-only
docker compose build
docker compose up -d --wait --wait-timeout 120
docker image prune -f >/dev/null
docker compose ps

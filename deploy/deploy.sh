#!/bin/sh
# Puts the newest main online:  deploy/deploy.sh
# If the build fails, the running version stays.
set -eu
main() {
    cd "$(dirname "$0")"
    git pull --ff-only
    docker compose build
    docker compose up -d --wait --wait-timeout 120
    docker image prune -f --filter label=thestatsmerchant >/dev/null # not those of other websites
    docker compose ps
}
main; exit # read as a whole before it starts, because git pull can change this file

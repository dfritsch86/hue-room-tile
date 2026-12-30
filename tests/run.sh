#!/bin/sh
# Runs the tests against a fresh Home Assistant in Docker: tests/run.sh [version] [playwright options]
# RUN is the command to run instead of the tests, for example RUN="node my-script.js".
set -e
cd "$(dirname "$0")"
version="${1:-stable}"
[ $# -gt 0 ] && shift
port="${HA_PORT:-18123}"
card="$(basename ../*.js .js)"
name="$card-test-$port"
export TEST_OUTPUT="${TEST_OUTPUT:-$(pwd)/output}"
rm -rf "$TEST_OUTPUT/config" "$TEST_OUTPUT/.login.json"
mkdir -p "$TEST_OUTPUT/config/www"
cp -R ha/. "$TEST_OUTPUT/config/"
cp "../$card.js" "$TEST_OUTPUT/config/www/"

stop() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap stop EXIT
stop
# HA_DOCKER can have more options for Docker. The configuration is copied into the container, so nothing it writes ends up here.
docker create $HA_DOCKER --name "$name" -p "127.0.0.1:$port:8123" "${HA_IMAGE:-ghcr.io/home-assistant/home-assistant}:$version" >/dev/null
docker cp -q "$TEST_OUTPUT/config/." "$name:/config/"
docker start "$name" >/dev/null

export HA_URL="http://127.0.0.1:$port"
result=0
if [ -n "$RUN" ]; then $RUN || result=$?; else npx playwright test "$@" || result=$?; fi
docker logs "$name" > "$TEST_OUTPUT/home-assistant.log" 2>&1 || true
exit $result

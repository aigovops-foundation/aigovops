#!/usr/bin/env bash
# CI smoke: bring the stack up with the local defaults, prove the public API is alive
# (401 without a key), prove the backup script produces a real dump, tear everything down.
set -uo pipefail
cd "$(dirname "$0")"
url="http://127.0.0.1:${POSTIZ_PORT:-4007}/api/public/v1/integrations"
cleanup() { docker compose down -v --remove-orphans >/dev/null 2>&1; }
trap cleanup EXIT

docker compose up -d --wait --wait-timeout 600 || { docker compose ps; docker compose logs --tail 80; exit 1; }

code=000
for _ in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "$url" || true)
  [ "$code" = "401" ] && break
  sleep 5
done
echo "GET $url -> $code"
if [ "$code" != "401" ]; then docker compose logs --tail 120 postiz; exit 1; fi

BACKUP_DIR=$(mktemp -d) ./backup.sh || exit 1
echo "smoke ok"

#!/usr/bin/env bash
# One command, run on the host, from this folder:   ./deploy.sh
# First run: makes .env from env.example and generates the three secrets.
# Every run: checks .env, starts or updates the stack, installs the nightly backup.
# It does not touch DNS, a firewall, or anything outside this folder and /etc/cron.d/postiz-backup.
set -euo pipefail
cd "$(dirname "$0")"

if [ ! -f .env ]; then
  cp env.example .env
  for name in JWT_SECRET POSTGRES_PASSWORD TEMPORAL_DB_PASSWORD; do
    value=$(openssl rand -hex 32)
    sed -i "s|^${name}=.*|${name}=${value}|" .env
  done
  chmod 600 .env
  echo "Made .env with fresh secrets. Save a copy of it in 1Password."
fi

set -a; . ./.env; set +a
for name in POSTIZ_DOMAIN POSTIZ_URL JWT_SECRET POSTGRES_PASSWORD TEMPORAL_DB_PASSWORD; do
  if [ -z "${!name:-}" ]; then echo "deploy: $name is empty in .env" >&2; exit 1; fi
done
case "$POSTIZ_URL" in
  https://*) ;;
  *) echo "deploy: POSTIZ_URL must start with https:// (LinkedIn fetches pictures over https)" >&2; exit 1 ;;
esac
if [ "${NOT_SECURED:-false}" != "false" ]; then
  echo "deploy: NOT_SECURED must be false behind https" >&2; exit 1
fi

profile=()
if ss -ltnH 2>/dev/null | awk '{print $4}' | grep -qE ':(80|443)$' \
   && ! docker compose ps --status running caddy 2>/dev/null | grep -q caddy; then
  echo "Ports 80/443 are taken by the host's own web server: not starting Caddy here."
  echo "Add the block from RUNBOOK.md (step 2, option B) to that server."
else
  profile=(--profile caddy)
fi

docker compose "${profile[@]}" pull
docker compose "${profile[@]}" up -d --wait --wait-timeout 600

cat > /etc/cron.d/postiz-backup <<CRON
# Nightly Postiz backup, 03:17 host time. Installed by deploy/postiz/deploy.sh.
17 3 * * * root $(pwd)/backup.sh >> /var/log/postiz-backup.log 2>&1
CRON
chmod 644 /etc/cron.d/postiz-backup

code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${POSTIZ_PORT:-4007}/api/public/v1/integrations" || true)
echo "API answered $code without a key (401 means it is alive)."
[ "$code" = "401" ]

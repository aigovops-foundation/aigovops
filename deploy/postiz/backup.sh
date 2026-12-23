#!/usr/bin/env bash
# Nightly backup: a compressed dump of the Postiz database and a tarball of the uploads.
# Keeps KEEP_DAYS days in BACKUP_DIR. Installed as a cron job by deploy.sh.
# Restore: RUNBOOK.md, "Restore".
set -euo pipefail
cd "$(dirname "$0")"
BACKUP_DIR=${BACKUP_DIR:-/var/backups/postiz}
KEEP_DAYS=${KEEP_DAYS:-14}
stamp=$(date -u +%Y%m%d-%H%M%S)
umask 077
mkdir -p "$BACKUP_DIR"

dump="$BACKUP_DIR/postiz-db-$stamp.sql.gz"
docker compose exec -T postiz-postgres pg_dump -U postiz -d postiz --clean --if-exists | gzip > "$dump.part"
# A dump that died half way is small and has no trailer; refuse to call it a backup.
gzip -t "$dump.part"
zcat "$dump.part" | tail -5 | grep -q "PostgreSQL database dump complete"
mv "$dump.part" "$dump"

uploads="$BACKUP_DIR/postiz-uploads-$stamp.tar.gz"
docker compose exec -T postiz tar -C / -czf - uploads > "$uploads.part"
gzip -t "$uploads.part"
mv "$uploads.part" "$uploads"

find "$BACKUP_DIR" -name 'postiz-*.gz' -mtime +"$KEEP_DAYS" -delete
echo "$(date -u +%FT%TZ) backup ok: $dump ($(du -h "$dump" | cut -f1)), $uploads ($(du -h "$uploads" | cut -f1))"

#!/usr/bin/env bash
# Logical PostgreSQL backup (custom format, compressed), with retention.
#   scripts/backup-db.sh [backup-dir]   (cron: 0 2 * * *  → daily 02:00, keep 14)
set -euo pipefail
DIR="${1:-./backups}"; mkdir -p "$DIR"
FILE="$DIR/worksphere-$(date -u +%Y%m%dT%H%M%SZ).dump"
if command -v docker >/dev/null && docker compose ps postgres >/dev/null 2>&1; then
  docker compose exec -T postgres pg_dump -U "${POSTGRES_USER:-worksphere}" -d "${POSTGRES_DB:-worksphere}" -Fc > "$FILE"
else
  pg_dump "${DATABASE_URL:?set DATABASE_URL}" -Fc -f "$FILE"
fi
sha256sum "$FILE" > "$FILE.sha256" 2>/dev/null || shasum -a 256 "$FILE" > "$FILE.sha256"
ls -1t "$DIR"/*.dump | tail -n +15 | xargs -r rm -f
echo "backup written: $FILE"

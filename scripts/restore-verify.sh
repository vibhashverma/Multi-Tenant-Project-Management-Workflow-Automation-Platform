#!/usr/bin/env bash
# Restore a backup into a throwaway database and verify row counts.
#   scripts/restore-verify.sh <dump-file> <admin-url-without-db>
set -euo pipefail
DUMP="$1"; BASE="$2"; DB="worksphere_restore_check"
psql "$BASE/postgres" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
pg_restore --no-owner -d "$BASE/$DB" "$DUMP"
psql "$BASE/$DB" -At -c "select 'organizations', count(*) from organizations union all select 'users', count(*) from users union all select 'tasks', count(*) from tasks union all select 'audit_logs', count(*) from audit_logs"
psql "$BASE/postgres" -c "DROP DATABASE $DB"

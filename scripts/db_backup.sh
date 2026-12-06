#!/bin/sh
set -eu

BACKUP_DIR="/backups"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
mkdir -p "$BACKUP_DIR"

run_backup() {
  STAMP=$(date -u +"%Y%m%d_%H%M%S")
  FILE="${BACKUP_DIR}/${POSTGRES_DB}_${STAMP}.sql.gz"
  echo "[db_backup] Creating backup: ${FILE}"
  pg_dump -h "${POSTGRES_HOST:-db}" -p "${POSTGRES_PORT:-5432}" -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" \
    | gzip -9 > "${FILE}.tmp"
  mv "${FILE}.tmp" "${FILE}"
  find "$BACKUP_DIR" -name "*.sql.gz" -type f -mtime +"$RETENTION_DAYS" -delete
  echo "[db_backup] Done. Retained last ${RETENTION_DAYS} days."
}

# Wait until PostgreSQL accepts connections
until pg_isready -h "${POSTGRES_HOST:-db}" -p "${POSTGRES_PORT:-5432}" -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" >/dev/null 2>&1; do
  sleep 2
done

# Run initial backup on startup, then every 24h
run_backup
while true; do
  sleep 86400
  run_backup
done

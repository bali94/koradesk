#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="/var/backups/koradesk"
RETENTION_DAYS=14
STAMP="$(date -u +%Y-%m-%d_%H%M%SZ)"
OUT_FILE="${BACKUP_DIR}/koradesk_${STAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

docker exec koradesk-db-1 pg_dump -U koradesk_owner -d koradesk --no-owner --no-privileges \
  | gzip -9 > "${OUT_FILE}"

chmod 600 "${OUT_FILE}"

if [ ! -s "${OUT_FILE}" ]; then
  echo "Backup failed: empty archive ${OUT_FILE}" >&2
  rm -f "${OUT_FILE}"
  exit 1
fi

find "${BACKUP_DIR}" -type f -name 'koradesk_*.sql.gz' -mtime +${RETENTION_DAYS} -delete
echo "Backup OK: ${OUT_FILE} ($(du -h "${OUT_FILE}" | cut -f1))"

#!/usr/bin/env bash
# =============================================================================
# Kiosk Manager — резервное копирование (RED OS 8)
# Запуск: systemctl start kiosk-manager-backup.service (или вручную от root).
# Делает: pg_dump kiosk_manager -> gzip; rsync медиа; ротация 7 дней.
# Результат: /var/backups/kiosk-manager/
# =============================================================================
set -euo pipefail

BACKUP_DIR="/var/backups/kiosk-manager"
MEDIA_SRC="/var/lib/kiosk-manager/media/"
DB_NAME="kiosk_manager"
RETENTION_DAYS=7

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

STAMP="$(date +%F)"
DUMP_FILE="${BACKUP_DIR}/pg_${STAMP}.sql.gz"

echo "==> Бэкап БД ${DB_NAME} -> ${DUMP_FILE}"
su - postgres -c "pg_dump ${DB_NAME}" | gzip > "${DUMP_FILE}"
chmod 600 "${DUMP_FILE}"

echo "==> Копирование медиа ${MEDIA_SRC} -> ${BACKUP_DIR}/media/"
mkdir -p "${BACKUP_DIR}/media"
rsync -a "${MEDIA_SRC}" "${BACKUP_DIR}/media/"

echo "==> Ротация: удаляю дампы старше ${RETENTION_DAYS} дней"
find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'pg_*.sql.gz' -mtime +"${RETENTION_DAYS}" -print -delete

echo "==> Бэкап завершён:"
ls -lh "${BACKUP_DIR}"

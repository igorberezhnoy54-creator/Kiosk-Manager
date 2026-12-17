#!/usr/bin/env bash
# =============================================================================
# Kiosk Manager — обновление установленной системы (RED OS 8)
# Запуск от root из каталога репозитория: sudo bash deploy/update.sh
# Шаги: git pull -> зависимости backend -> миграции -> сборка admin -> restart.
# Повторный запуск безопасен.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

APP_USER="kiosk"
BACKEND_DIR="/opt/kiosk-manager/backend"
ADMIN_DIST_TARGET="/opt/kiosk-manager/admin/dist"
ENV_FILE="/etc/kiosk-manager/backend.env"

log() { echo "==> $*"; }
die() { echo "ОШИБКА: $*" >&2; exit 1; }

[[ "$(id -u)" -eq 0 ]] || die "Скрипт должен запускаться от root (sudo bash deploy/update.sh)."
[[ -f "${ENV_FILE}" ]] || die "Не найден ${ENV_FILE}. Сначала выполни deploy/install_redos8.sh."

# --- 1. Обновление кода из git -------------------------------------------------
if [[ -d "${REPO_ROOT}/.git" ]]; then
    log "git pull в ${REPO_ROOT}"
    git -C "${REPO_ROOT}" pull --ff-only
else
    log "Это не git-репозиторий (${REPO_ROOT}/.git отсутствует) — пропускаю git pull. Обнови файлы вручную (scp/rsync) и запусти снова."
fi

# --- 1.5. Обновление самих деплой-скриптов в /opt -------------------------------
install -Dm 755 "${SCRIPT_DIR}/backup.sh" "/opt/kiosk-manager/deploy/backup.sh"
install -Dm 755 "${SCRIPT_DIR}/update.sh" "/opt/kiosk-manager/deploy/update.sh"

# --- 2. Зависимости бэкенда в venv ---------------------------------------------
if [[ ! -x "${BACKEND_DIR}/.venv/bin/pip" ]]; then
    die "Нет ${BACKEND_DIR}/.venv — сначала выполни deploy/install_redos8.sh."
fi
log "Обновляю зависимости backend (pip install -r requirements.txt)"
su - "${APP_USER}" -s /bin/bash -c "cd '${BACKEND_DIR}' && .venv/bin/pip install --upgrade pip && .venv/bin/pip install -r requirements.txt"

# --- 3. Миграции ----------------------------------------------------------------
log "Запускаю alembic upgrade head"
su - "${APP_USER}" -s /bin/bash -c "cd '${BACKEND_DIR}' && set -a && . '${ENV_FILE}' && set +a && .venv/bin/alembic upgrade head"

# --- 4. Сборка админки ------------------------------------------------------------
if [[ -f "${REPO_ROOT}/admin/package.json" ]]; then
    log "Собираю admin (npm ci && npm run build)"
    pushd "${REPO_ROOT}/admin" >/dev/null
    if command -v npm >/dev/null 2>&1; then
        npm ci
        npm run build
    else
        popd >/dev/null
        die "npm не найден на машине оператора. Установи Node.js (например, dnf install nodejs npm) и запусти снова."
    fi
    popd >/dev/null

    if [[ -d "${REPO_ROOT}/admin/dist" ]]; then
        log "Копирую admin/dist -> ${ADMIN_DIST_TARGET}"
        mkdir -p "${ADMIN_DIST_TARGET}"
        rsync -a --delete "${REPO_ROOT}/admin/dist/" "${ADMIN_DIST_TARGET}/"
        restorecon -R "${ADMIN_DIST_TARGET}" >/dev/null 2>&1 || true
    else
        die "После сборки admin/dist не найден."
    fi
else
    log "admin/package.json не найден — пропускаю сборку админки."
fi

# --- 5. Перезапуск сервиса ----------------------------------------------------------
log "Перезапускаю kiosk-manager-backend"
systemctl restart kiosk-manager-backend.service
systemctl is-active --quiet kiosk-manager-backend.service \
    && log "kiosk-manager-backend активен" \
    || die "kiosk-manager-backend не поднялся — см. journalctl -u kiosk-manager-backend"

echo "==> Обновление завершено успешно."

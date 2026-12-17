#!/usr/bin/env bash
# =============================================================================
# Kiosk Manager — идемпотентная установка на RED OS 8 (RedOS 8)
# Запуск: sudo bash deploy/install_redos8.sh   (нужен root)
# Повторный запуск безопасен: все шаги идут через проверки существования.
# =============================================================================
set -euo pipefail

# --- Пути и константы -------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

APP_USER="kiosk"
APP_HOME="/opt/kiosk-manager"
BACKEND_DIR="${APP_HOME}/backend"
ADMIN_DIST_TARGET="${APP_HOME}/admin/dist"
MEDIA_ROOT="/var/lib/kiosk-manager/media"
CONFIG_DIR="/etc/kiosk-manager"
PASS_FILE="${CONFIG_DIR}/db_password"
ENV_FILE="${CONFIG_DIR}/backend.env"

DB_NAME="kiosk_manager"
DB_ROLE="kiosk"
PGDATA_DIR="/var/lib/pgsql/data"

PKGS=(python3.11 python3.11-pip postgresql-server postgresql-contrib nginx firewalld)

log()  { echo "==> $*"; }
warn() { echo "!!! ВНИМАНИЕ: $*" >&2; }
die()  { echo "ОШИБКА: $*" >&2; exit 1; }

# --- 0. Проверки ------------------------------------------------------------
[[ "$(id -u)" -eq 0 ]] || die "Скрипт должен запускаться от root (sudo bash deploy/install_redos8.sh)."

if [[ ! -f "${REPO_ROOT}/backend/requirements.txt" ]]; then
    die "Не найден ${REPO_ROOT}/backend/requirements.txt. Положи полный репозиторий проекта на машину и запускай скрипт из его каталога."
fi

# --- 1. Пакеты --------------------------------------------------------------
for pkg in "${PKGS[@]}"; do
    if rpm -q "${pkg}" >/dev/null 2>&1; then
        log "Пакет уже установлен: ${pkg}"
    else
        log "Устанавливаю пакет: ${pkg}"
        dnf install -y "${pkg}"
    fi
done

# semanage нужен для SELinux-шагов (иногда отсутствует в минимальной установке)
if ! command -v semanage >/dev/null 2>&1; then
    log "Устанавливаю policycoreutils-python-utils (для semanage)"
    dnf install -y policycoreutils-python-utils
fi

# --- 2. Пользователь и каталоги ---------------------------------------------
if id -u "${APP_USER}" >/dev/null 2>&1; then
    log "Пользователь ${APP_USER} уже существует"
else
    log "Создаю пользователя ${APP_USER}"
    useradd --system --create-home --shell /sbin/nologin "${APP_USER}"
fi

mkdir -p "${BACKEND_DIR}" "${ADMIN_DIST_TARGET}" "${MEDIA_ROOT}" "${CONFIG_DIR}"
chmod 700 "${CONFIG_DIR}"
chown root:root "${CONFIG_DIR}"
chown -R "${APP_USER}:${APP_USER}" "${MEDIA_ROOT}"
chmod 750 "${MEDIA_ROOT}"
log "Каталоги подготовлены: ${APP_HOME}, ${MEDIA_ROOT}"

# --- 3. Копирование кода бэкенда --------------------------------------------
# rsync с --delete, но .venv и __pycache__ защищены от удаления (идемпотентность).
rsync -a --delete \
    --exclude '.venv' \
    --exclude '__pycache__' \
    --exclude '*.pyc' \
    "${REPO_ROOT}/backend/" "${BACKEND_DIR}/"
log "Код бэкенда скопирован в ${BACKEND_DIR}"

# --- 4. PostgreSQL: initdb, служба, БД и роль --------------------------------
if [[ ! -s "${PGDATA_DIR}/PG_VERSION" ]]; then
    log "Инициализирую кластер PostgreSQL (postgresql-setup --initdb)"
    postgresql-setup --initdb
else
    log "Кластер PostgreSQL уже инициализирован"
fi

systemctl enable --now postgresql
log "Жду готовности PostgreSQL"
for i in $(seq 1 30); do
    if pg_isready -q; then break; fi
    sleep 1
    [[ "${i}" -eq 30 ]] && die "PostgreSQL не ответил за 30 секунд"
done

# Пароль БД: генерируем один раз и храним в /etc/kiosk-manager/db_password.
# Символы + / = из base64 убираем, чтобы пароль был безопасен в DATABASE_URL.
mkdir -p "${CONFIG_DIR}"
if su - postgres -c "psql -tAc \"SELECT 1 FROM pg_roles WHERE rolname='${DB_ROLE}'\"" | grep -q 1; then
    log "Роль БД ${DB_ROLE} уже существует"
    if [[ -f "${PASS_FILE}" ]]; then
        DB_PASS="$(cat "${PASS_FILE}")"
    else
        warn "Роль ${DB_ROLE} есть, но файл пароля ${PASS_FILE} потерян. Генерирую новый пароль и синхронизирую его через ALTER ROLE."
        DB_PASS="$(tr -d '+/=' <<<"$(openssl rand -base64 18)")"
        umask 077
        printf '%s\n' "${DB_PASS}" > "${PASS_FILE}"
        su - postgres -c "psql -c \"ALTER ROLE ${DB_ROLE} LOGIN PASSWORD '${DB_PASS}';\""
    fi
else
    log "Генерирую пароль для роли ${DB_ROLE}"
    DB_PASS="$(tr -d '+/=' <<<"$(openssl rand -base64 18)")"
    umask 077
    printf '%s\n' "${DB_PASS}" > "${PASS_FILE}"
    su - postgres -c "psql -c \"CREATE ROLE ${DB_ROLE} LOGIN PASSWORD '${DB_PASS}';\""
fi
chmod 600 "${PASS_FILE}"
chown root:root "${PASS_FILE}"

if su - postgres -c "psql -tAc \"SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'\"" | grep -q 1; then
    log "БД ${DB_NAME} уже существует"
else
    log "Создаю БД ${DB_NAME}"
    su - postgres -c "psql -c \"CREATE DATABASE ${DB_NAME} OWNER ${DB_ROLE};\""
fi

# --- 5. virtualenv и зависимости --------------------------------------------
if [[ ! -x "${BACKEND_DIR}/.venv/bin/python" ]]; then
    log "Создаю виртуальное окружение python3.11"
    rm -rf "${BACKEND_DIR}/.venv"
    su - "${APP_USER}" -s /bin/bash -c "cd '${BACKEND_DIR}' && python3.11 -m venv .venv"
else
    log ".venv уже существует"
fi

chown -R "${APP_USER}:${APP_USER}" "${BACKEND_DIR}"

log "Устанавливаю зависимости из requirements.txt (pip)"
su - "${APP_USER}" -s /bin/bash -c "cd '${BACKEND_DIR}' && .venv/bin/pip install --upgrade pip && .venv/bin/pip install -r requirements.txt"

# --- 6. Файл конфигурации окружения ------------------------------------------
if [[ ! -f "${ENV_FILE}" ]]; then
    log "Создаю ${ENV_FILE}"
    JWT_SECRET="$(openssl rand -base64 48 | tr -d '+/=' )"
    cat > "${ENV_FILE}" <<EOF
DATABASE_URL=postgresql+psycopg2://${DB_ROLE}:${DB_PASS}@127.0.0.1:5432/${DB_NAME}
JWT_SECRET=${JWT_SECRET}
JWT_ALG=HS256
ACCESS_TTL_MIN=60
REFRESH_TTL_DAYS=7
MEDIA_ROOT=${MEDIA_ROOT}
MAX_UPLOAD_BYTES=209715200
CORS_ORIGINS=http://localhost
EOF
    chmod 600 "${ENV_FILE}"
    chown root:"${APP_USER}" "${ENV_FILE}"
else
    log "${ENV_FILE} уже существует — оставляю без изменений"
fi

# --- 7. Миграции Alembic (от пользователя kiosk) ------------------------------
log "Запускаю alembic upgrade head"
su - "${APP_USER}" -s /bin/bash -c "cd '${BACKEND_DIR}' && set -a && . '${ENV_FILE}' && set +a && .venv/bin/alembic upgrade head"

# --- 8. Сборка/копирование admin/dist -----------------------------------------
if [[ -d "${REPO_ROOT}/admin/dist" ]]; then
    log "Копирую admin/dist -> ${ADMIN_DIST_TARGET}"
    mkdir -p "${ADMIN_DIST_TARGET}"
    rsync -a --delete "${REPO_ROOT}/admin/dist/" "${ADMIN_DIST_TARGET}/"
else
    warn "admin/dist не найден на машине оператора (${REPO_ROOT}/admin/dist). Админку можно будет скопировать после сборки: cd admin && npm ci && npm run build, затем запустить этот скрипт снова."
fi
restorecon -R "${ADMIN_DIST_TARGET}" >/dev/null 2>&1 || true

# --- 9. systemd-юниты и скрипты деплоя -----------------------------------------
# Timer-юнит вызывает /opt/kiosk-manager/deploy/backup.sh — копируем скрипты туда.
install -Dm 755 "${SCRIPT_DIR}/backup.sh" "${APP_HOME}/deploy/backup.sh"
install -Dm 755 "${SCRIPT_DIR}/update.sh" "${APP_HOME}/deploy/update.sh"
for unit in kiosk-manager-backend.service kiosk-manager-backup.service kiosk-manager-backup.timer; do
    if [[ -f "${SCRIPT_DIR}/../systemd/${unit}" ]]; then
        log "Устанавливаю ${unit}"
        install -m 644 "${SCRIPT_DIR}/../systemd/${unit}" "/etc/systemd/system/${unit}"
    else
        die "Отсутствует ${SCRIPT_DIR}/../systemd/${unit}"
    fi
done
systemctl daemon-reload
systemctl enable --now kiosk-manager-backend.service
systemctl enable kiosk-manager-backup.timer
systemctl restart kiosk-manager-backup.timer
log "kiosk-manager-backend запущен; backup-timer включён (ежедневно в 03:00)"

# --- 10. nginx -------------------------------------------------------------------
log "Настраиваю nginx"
install -m 644 "${SCRIPT_DIR}/../nginx/kiosk-manager.conf" /etc/nginx/conf.d/kiosk-manager.conf
nginx -t
systemctl enable --now nginx
systemctl reload nginx || systemctl restart nginx

# --- 11. firewalld ----------------------------------------------------------------
systemctl enable --now firewalld
firewall-cmd --permanent --add-service=http
firewall-cmd --permanent --add-service=https
firewall-cmd --reload
log "firewalld: порты http/https открыты"

# --- 12. SELinux -------------------------------------------------------------------
if command -v semanage >/dev/null 2>&1; then
    semanage fcontext -a -t httpd_sys_content_t "${ADMIN_DIST_TARGET}(/.*)?" 2>/dev/null \
        || semanage fcontext -m -t httpd_sys_content_t "${ADMIN_DIST_TARGET}(/.*)?" 2>/dev/null \
        || warn "semanage fcontext для ${ADMIN_DIST_TARGET} не применён (возможно, правило уже есть)"
    semanage fcontext -a -t httpd_sys_rw_content_t "${MEDIA_ROOT}(/.*)?" 2>/dev/null \
        || semanage fcontext -m -t httpd_sys_rw_content_t "${MEDIA_ROOT}(/.*)?" 2>/dev/null \
        || warn "semanage fcontext для ${MEDIA_ROOT} не применён (возможно, правило уже есть)"
    restorecon -Rv "${ADMIN_DIST_TARGET}" "${MEDIA_ROOT}" || true
    setsebool -P httpd_can_network_connect 1
    log "SELinux-контексты применены, httpd_can_network_connect=on"
else
    warn "semanage недоступен — пропущено. Установи policycoreutils-python-utils и повтори шаги SELinux вручную."
fi

# --- 13. Seed ------------------------------------------------------------------------
log "Запускаю seed (админ school, демо-данные)"
su - "${APP_USER}" -s /bin/bash -c "cd '${BACKEND_DIR}' && set -a && . '${ENV_FILE}' && set +a && .venv/bin/python scripts/seed.py"

# --- 14. Итоговый вывод ---------------------------------------------------------------
SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
[[ -n "${SERVER_IP}" ]] || SERVER_IP="<IP-адрес-этой-машины>"

echo
echo "=============================================================================="
echo " Kiosk Manager установлен."
echo
echo " URL админки и API:      http://${SERVER_IP}/"
echo " API (health check):     http://${SERVER_IP}/api/health"
echo " Пароль БД:              ${PASS_FILE}   (только root, chmod 600)"
echo " Конфиг бэкенда:         ${ENV_FILE}"
echo " Логи бэкенда:           journalctl -u kiosk-manager-backend -f"
echo " Лог-файлы nginx:        /var/log/nginx/"
echo " Бэкапы:                 /var/backups/kiosk-manager/ (timer, ежедневно 03:00)"
echo
echo " Учётная запись админа по умолчанию — см. README.md"
echo " (логин и демо-пароль создаются scripts/seed.py и здесь не печатаются)."
echo "=============================================================================="

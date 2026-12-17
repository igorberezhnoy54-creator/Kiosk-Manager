#!/usr/bin/env bash
# =============================================================================
# Kiosk Manager — установка клиент-киоска на RED OS 8 (и другой Linux).
#
# Запуск:  sudo bash install.sh      (нужен root)
# Ставит:  launch-скрипт в /opt/kiosk-client, конфиг в /etc/kiosk-client/config,
#          systemd-сервис kiosk-client.service (автозапуск при загрузке).
# Идемпотентно: повторный запуск безопасен (существующий конфиг не перезаpisывает).
#
# После установки: при первом запуске введите адрес сервера (диалог zenity),
# затем один раз залогинься в открывшемся браузере ролью display — сессия
# сохранится в профиле. Дальше киоск открывается сам. Смена адреса сервера:
# sudo kiosk-configure. Подробности и траблшутинг — в README.md.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="/opt/kiosk-client"
CONFIG_DIR="/etc/kiosk-client"
CONFIG_FILE="${CONFIG_DIR}/config"
PROFILE_DIR="/var/lib/kiosk-client/profile"
SERVICE_FILE="/etc/systemd/system/kiosk-client.service"

log() { echo "==> $*"; }
die() { echo "ОШИБКА: $*" >&2; exit 1; }

[[ "$(id -u)" -eq 0 ]] || die "Запусти от root: sudo bash install.sh"

# --- 1. Браузер (Chromium/Chrome), если нет ---------------------------------
if ! command -v chromium-browser >/dev/null 2>&1 \
   && ! command -v chromium >/dev/null 2>&1 \
   && ! command -v google-chrome >/dev/null 2>&1; then
  log "Chromium не найден — устанавливаю (dnf)..."
  dnf install -y chromium || die "Не удалось установить chromium. Поставь вручную (dnf install -y chromium) и запусти снова."
else
  log "Браузер уже установлен."
fi

# --- 1b. Zenity (диалог ввода адреса при первом запуске) ---------------------
if ! command -v zenity >/dev/null 2>&1; then
  log "Zenity не найден — устанавливаю (диалог ввода адреса)..."
  dnf install -y zenity || log "ПРЕДУПРЕЖДЕНИЕ: zenity не установлен — адрес можно ввести через kiosk-configure из терминала."
else
  log "Zenity уже установлен."
fi

# --- 2. Каталоги + launch-скрипт --------------------------------------------
log "Устанавливаю launch-скрипт в ${INSTALL_DIR}..."
mkdir -p "$INSTALL_DIR" "$CONFIG_DIR" "$PROFILE_DIR"
install -m 0755 "${SCRIPT_DIR}/kiosk.sh" "${INSTALL_DIR}/kiosk.sh"

# Удобная команда смены адреса сервера: kiosk-configure.
cat > /usr/local/bin/kiosk-configure <<'WRAPPER'
#!/usr/bin/env bash
exec /opt/kiosk-client/kiosk.sh configure "$@"
WRAPPER
chmod 0755 /usr/local/bin/kiosk-configure

# --- 3. Конфиг (существующий не перезаписываем) -----------------------------
if [[ ! -f "$CONFIG_FILE" ]]; then
  log "Создаю конфиг ${CONFIG_FILE}..."
  install -m 0644 "${SCRIPT_DIR}/config.example" "$CONFIG_FILE"
else
  log "Конфиг уже существует — не перезаписываю: $CONFIG_FILE"
fi

# --- 4. Пользователь графической сессии (для автозапуска) --------------------
# SUDO_USER — кто запускал sudo; иначе LOGNAME; иначе root.
KIOSK_USER="${SUDO_USER:-${LOGNAME:-root}}"
USER_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6)"
[[ -n "$USER_HOME" ]] || USER_HOME="/home/${KIOSK_USER}"
XAUTHORITY="${USER_HOME}/.Xauthority"
# Пользователь-киоск пишет state-файл адреса + профиль браузера в /var/lib/kiosk-client.
chown -R "$KIOSK_USER" /var/lib/kiosk-client 2>/dev/null || true
if [[ "$KIOSK_USER" == "root" ]]; then
  log "ВНИМАНИЕ: ставлю сервис на root. Для киоска под обычным пользователем"
  log "поправь User/XAUTHORITY в ${SERVICE_FILE} вручную (см. README)."
fi

# --- 5. systemd-сервис ------------------------------------------------------
log "Создаю systemd-сервис ${SERVICE_FILE}..."
cat > "$SERVICE_FILE" <<EOF
[Unit]
Description=Kiosk Manager kiosk client (RED OS)
After=network-online.target graphical.target
Wants=network-online.target

[Service]
Type=simple
User=${KIOSK_USER}
PAMName=login
Environment=KIOSK_CLIENT_CONFIG=${CONFIG_FILE}
Environment=DISPLAY=:0
Environment=XAUTHORITY=${XAUTHORITY}
ExecStart=${INSTALL_DIR}/kiosk.sh
Restart=always
RestartSec=5

[Install]
WantedBy=graphical.target
EOF

systemctl daemon-reload
systemctl enable kiosk-client.service
log "Сервис включён (автозапуск при загрузке через graphical.target)."
log ""
log "Готово."
log "Адрес сервера задаётся вручную: при первом запуске (диалог) или sudo kiosk-configure."
log "Запуск сейчас (после входа в графическую сессию):"
log "  sudo systemctl start kiosk-client.service"
log "Проверка статуса / лога:"
log "  systemctl status kiosk-client.service"
log "  journalctl -u kiosk-client.service -f"
log ""
log "Ручной запуск без сервиса (из сессии пользователя):"
log "  sudo KIOSK_CLIENT_CONFIG=${CONFIG_FILE} bash ${INSTALL_DIR}/kiosk.sh"
log "Подробности и траблшутинг — ${SCRIPT_DIR}/README.md"

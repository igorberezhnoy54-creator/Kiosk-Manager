#!/usr/bin/env bash
# =============================================================================
# Kiosk Manager — установка клиентского приложения для RED OS 8 / Linux (x64).
#
# Запуск из РАСПАКОВАННОГО архива:  sudo bash install.sh
# Ставит:
#   • приложение в /opt/kiosk-redos-client + лаунчер kiosk-redos;
#   • desktop-запись /usr/share/applications/kiosk-redos.desktop;
#   • systemd-сервис kiosk-redos.service (автозапуск при загрузке).
# Адрес сервера вводится вручную при первом запуске (экран настройки);
# смена адреса — Ctrl+Shift+S (как в Windows-клиенте).
# =============================================================================
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INSTALL_DIR="/opt/kiosk-redos-client"
SERVICE_FILE="/etc/systemd/system/kiosk-redos.service"
LAUNCHER="/usr/local/bin/kiosk-redos"

log() { echo "==> $*"; }
die() { echo "ОШИБКА: $*" >&2; exit 1; }

[[ "$(id -u)" -eq 0 ]] || die "Запусти от root: sudo bash install.sh"

# Имя бинарника приложения (kiosk-manager; старые пакеты — kiosk-windows-client).
BIN_NAME=""
for cand in kiosk-manager kiosk-windows-client; do
  if [[ -f "$SRC/$cand" ]]; then
    BIN_NAME="$cand"
    break
  fi
done
[[ -n "$BIN_NAME" ]] || die "Не найден исполняемый файл приложения в архиве (распакуй рядом с install.sh)."

# --- 1. Приложение в /opt + лаунчер ------------------------------------------
log "Устанавливаю приложение в $INSTALL_DIR..."
mkdir -p "$INSTALL_DIR"
cp -a "$SRC"/. "$INSTALL_DIR"/
chmod 0755 "$INSTALL_DIR/$BIN_NAME"

# Лаунчер: при запуске от root Electron требует --no-sandbox (проверка срабатывает
# ДО загрузки JS приложения, поэтому решается на уровне обёртки, а не кода).
cat > "$LAUNCHER" <<EOF
#!/usr/bin/env bash
# Лаунчер Kiosk Manager: добавляет --no-sandbox при запуске от root.
ARGS=()
if [ "\$(id -u)" -eq 0 ]; then ARGS+=(--no-sandbox); fi
exec "$INSTALL_DIR/$BIN_NAME" "\${ARGS[@]}" "\$@"
EOF
chmod 0755 "$LAUNCHER"
log "Лаунчер: $LAUNCHER"

# --- 2. Desktop-запись --------------------------------------------------------
cat > /usr/share/applications/kiosk-redos.desktop <<EOF
[Desktop Entry]
Type=Application
Name=Kiosk Manager
GenericName=Digital signage kiosk
Comment=Клиент-киоск Kiosk Manager (адрес сервера вводится при первом запуске)
Exec=$LAUNCHER %U
Terminal=false
Categories=Education;
EOF
log "Desktop-запись: /usr/share/applications/kiosk-redos.desktop"

# --- 3. systemd-сервис (автозапуск при загрузке) ------------------------------
KIOSK_USER="${SUDO_USER:-${LOGNAME:-root}}"
USER_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6)"
[[ -n "$USER_HOME" ]] || USER_HOME="/home/${KIOSK_USER}"
XAUTHORITY="${USER_HOME}/.Xauthority"
if [[ "$KIOSK_USER" == "root" ]]; then
  log "ВНИМАНИЕ: сервис ставится на root. Для киоска под обычным пользователем"
  log "поправь User/XAUTHORITY в $SERVICE_FILE вручную."
fi
log "Создаю systemd-сервис $SERVICE_FILE..."
cat > "$SERVICE_FILE" <<EOF
[Unit]
Description=Kiosk Manager kiosk client (RED OS / Linux)
After=network-online.target graphical.target
Wants=network-online.target

[Service]
Type=simple
User=${KIOSK_USER}
PAMName=login
Environment=DISPLAY=:0
Environment=XAUTHORITY=${XAUTHORITY}
Environment=ELECTRON_OZONE_PLATFORM_HINT=x11
ExecStart=${LAUNCHER}
Restart=always
RestartSec=5

[Install]
WantedBy=graphical.target
EOF

systemctl daemon-reload
systemctl enable kiosk-redos.service
log "Сервис включён (автозапуск при загрузке через graphical.target)."

log ""
log "Готово. Адрес сервера вводится на экране настройки при первом запуске."
log "Запуск сейчас (после входа в графическую сессию):"
log "  sudo systemctl start kiosk-redos.service"
log "Или из сессии пользователя:  kiosk-redos"
log "Проверка:  systemctl status kiosk-redos.service"

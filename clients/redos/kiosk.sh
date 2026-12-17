#!/usr/bin/env bash
# =============================================================================
# Kiosk Manager — клиент-киоск для RED OS 8 (и другого Linux с Chromium).
#
# Запускает браузер в режиме киоск (полный экран, без UI) на веб-киоск
# (/display) и перезапускает его при выходе/падении.
#
# АДРЕС СЕРВЕРА задаётся вручную после установки (не зашит в пакет):
#   • при первом запуске появится диалог ввода адреса (zenity) — введите
#     адрес сервера Kiosk Manager, например http://192.168.1.10:8000;
#   • сменить адрес позже:  sudo kiosk-configure  (или sudo bash kiosk.sh configure).
# Адрес сохраняется в /var/lib/kiosk-client/server_url и переживает перезагрузки.
#
# Конфиг (профиль, паузы, браузер) — из /etc/kiosk-client/config
# (переопределяется KIOSK_CLIENT_CONFIG). SERVER_URL в конфиге — необязательный
# переопределяющий адрес для продвинутых сценариев.
#
# Ручной запуск:  sudo KIOSK_CLIENT_CONFIG=./config.example bash kiosk.sh
# =============================================================================
set -uo pipefail

CONFIG_FILE="${KIOSK_CLIENT_CONFIG:-/etc/kiosk-client/config}"
if [[ -f "$CONFIG_FILE" ]]; then
  # shellcheck disable=SC1090
  source "$CONFIG_FILE"
fi

# --- Параметры (переопределяются через /etc/kiosk-client/config) -------------
SERVER_URL="${SERVER_URL:-}"                            # адрес сервера (пуст → спросить)
PROFILE_DIR="${PROFILE_DIR:-/var/lib/kiosk-client/profile}"
RESTART_DELAY="${RESTART_DELAY:-3}"                     # пауза перед рестартом, c
KIOSK_FLAGS="${KIOSK_FLAGS:-}"                          # доп. флаги браузера
KIOSK_BROWSER="${KIOSK_BROWSER:-}"                      # принудительный браузер
STATE_FILE="${KIOSK_STATE_FILE:-/var/lib/kiosk-client/server_url}"  # введённый адрес

log() { echo "==> $*"; }
die() { echo "ОШИБКА: $*" >&2; exit 1; }

# --- Ввод адреса через GUI (zenity) или терминал -----------------------------
prompt_server_url() {
  local prompt_text="$1" entered=""
  if command -v zenity >/dev/null 2>&1 && [[ -n "${DISPLAY:-}" ]]; then
    entered="$(zenity --entry --title='Kiosk Manager' --text="$prompt_text" \
      --width=560 2>/dev/null || true)"
  elif [[ -t 0 ]]; then
    read -r -p "$prompt_text " entered || true
  fi
  entered="$(printf '%s' "$entered" | tr -d '[:space:]')"
  printf '%s' "${entered%/}"
}

# --- Определение адреса: конфиг → state-файл → интерактивный ввод ------------
resolve_server_url() {
  # 1) Явно задан в /etc/kiosk-client/config (приоритет для продвинутых сценариев)
  if [[ -n "$SERVER_URL" ]]; then
    SERVER_URL="${SERVER_URL%/}"
    return 0
  fi
  # 2) Сохранён при предыдущей настройке
  if [[ -f "$STATE_FILE" ]]; then
    local saved
    saved="$(head -n1 "$STATE_FILE" 2>/dev/null | tr -d '[:space:]')"
    if [[ -n "$saved" ]]; then
      SERVER_URL="${saved%/}"
      log "Адрес сервера: $SERVER_URL (из $STATE_FILE)"
      return 0
    fi
  fi
  # 3) Первый запуск — спрашиваем вручную
  log "Адрес сервера не задан — первый запуск, требуется настройка."
  local entered
  entered="$(prompt_server_url 'Введите адрес сервера Kiosk Manager (например http://192.168.1.10:8000):')"
  if [[ -z "$entered" ]]; then
    return 1
  fi
  if [[ ! "$entered" =~ ^https?:// ]]; then
    log "ПРЕДУПРЕЖДЕНИЕ: адрес без http:// или https:// — использую как введён."
  fi
  SERVER_URL="$entered"
  mkdir -p "$(dirname "$STATE_FILE")" 2>/dev/null || true
  if printf '%s\n' "$SERVER_URL" > "$STATE_FILE" 2>/dev/null; then
    log "Адрес сохранён в $STATE_FILE"
  else
    log "ПРЕДУПРЕЖДЕНИЕ: не удалось сохранить адрес в $STATE_FILE — спрошу при следующем запуске."
  fi
  return 0
}

# --- Режим смены адреса: sudo kiosk-configure / kiosk.sh configure -----------
if [[ "${1:-}" == "configure" ]]; then
  log "Смена адреса сервера Kiosk Manager..."
  new_url="$(prompt_server_url 'Введите НОВЫЙ адрес сервера (например http://192.168.1.10:8000):')"
  [[ -n "$new_url" ]] || die "Адрес не введён — конфиг не изменён."
  mkdir -p "$(dirname "$STATE_FILE")" 2>/dev/null || true
  printf '%s\n' "$new_url" > "$STATE_FILE" || die "Не удалось сохранить адрес в $STATE_FILE"
  log "Адрес сохранён: $new_url (в $STATE_FILE)"
  if command -v systemctl >/dev/null 2>&1; then
    if systemctl restart kiosk-client.service 2>/dev/null; then
      log "Сервис kiosk-client перезапущен."
    else
      log "Перезапустите сервис вручную: sudo systemctl restart kiosk-client"
    fi
  fi
  exit 0
fi

# --- Основной запуск ----------------------------------------------------------
resolve_server_url || die "Адрес сервера не задан. Задайте его: sudo kiosk-configure (или введите в диалоге при запуске)."

# --- Поиск браузера (Chromium/Chrome) ---------------------------------------
detect_browser() {
  local candidates=("$KIOSK_BROWSER" chromium-browser chromium google-chrome \
                    google-chrome-stable chrome)
  local b
  for b in "${candidates[@]}"; do
    if [[ -n "$b" ]] && command -v "$b" >/dev/null 2>&1; then
      command -v "$b"; return 0
    fi
  done
  return 1
}

BROWSER="$(detect_browser)" || die "Chromium/Chrome не найден. Установи: sudo dnf install -y chromium (или задай KIOSK_BROWSER в конфиге)."

mkdir -p "$PROFILE_DIR" 2>/dev/null || die "Нет прав на $PROFILE_DIR (задай PROFILE_DIR или запусти отroot)."

TARGET_URL="${SERVER_URL%/}/display"
log "Киоск: $BROWSER --kiosk $TARGET_URL"
log "Профиль: $PROFILE_DIR"

# --- Цикл запуска с автоперезапуском ----------------------------------------
while true; do
  # shellcheck disable=SC2086
  "$BROWSER" \
    --kiosk \
    --app="$TARGET_URL" \
    --user-data-dir="$PROFILE_DIR" \
    --no-first-run \
    --no-default-browser-check \
    --disable-session-crashed-bubble \
    --disable-infobars \
    --disable-translate \
    --password-store=basic \
    $KIOSK_FLAGS \
    || true
  log "Браузер завершился — перезапуск через ${RESTART_DELAY}s..."
  sleep "$RESTART_DELAY"
done

#!/usr/bin/env bash
# =============================================================================
# Kiosk Manager — запуск проекта с доступом из локальной сети.
#
# Запускает:
#   • backend (FastAPI/uvicorn) → http://0.0.0.0:8000
#   • admin   (Vite/React)      → http://0.0.0.0:5173
# Привязка 0.0.0.0 — сервер доступен с других устройств сети (киоски, планшеты,
#phones). Повторный запуск безопасен: прежние экземпляры останавливаются по PID
# (берётся из ss, НЕ pkill -f).
#
# Запуск:    bash start.sh
# Переопределение: KIOSK_HOST / KIOSK_BACKEND_PORT / KIOSK_ADMIN_PORT
# =============================================================================
set -uo pipefail

KIOSK="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HOST="${KIOSK_HOST:-0.0.0.0}"
BACKEND_PORT="${KIOSK_BACKEND_PORT:-8000}"
ADMIN_PORT="${KIOSK_ADMIN_PORT:-5173}"

log() { echo "==> $*"; }

# --- Остановить прежние экземпляры на нужных портах --------------------------
stop_port() {
  local port="$1" pid
  pid=$(ss -tlnp 2>/dev/null | grep ":$port\b" | grep -oP 'pid=\K[0-9]+' | head -1)
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null && log "Остановлен процесс на :$port (pid $pid)"
  fi
}
stop_port "$BACKEND_PORT"
stop_port "$ADMIN_PORT"
sleep 2

# --- Backend ------------------------------------------------------------------
if [ ! -x "$KIOSK/backend/.venv/bin/python3" ]; then
  log "ОШИБКА: нет .venv в $KIOSK/backend (сначала создай вирт.окружение)."
  exit 1
fi
cd "$KIOSK/backend"
nohup .venv/bin/python3 -m uvicorn app.main:app --host "$HOST" --port "$BACKEND_PORT" \
  > /tmp/kiosk-backend.log 2>&1 &
log "Backend → http://$HOST:$BACKEND_PORT (pid $!)"

# --- Admin --------------------------------------------------------------------
cd "$KIOSK/admin"
nohup npm run dev -- --host "$HOST" --port "$ADMIN_PORT" \
  > /tmp/kiosk-admin.log 2>&1 &
log "Admin → http://$HOST:$ADMIN_PORT (pid $!)"

sleep 6
IP=$(hostname -I 2>/dev/null | awk '{print $1}')
log "────────── Готово ──────────"
log "Админка (с других устройств): http://${IP:-$HOST}:$ADMIN_PORT"
log "Бэкенд (для клиентов):        http://${IP:-$HOST}:$BACKEND_PORT"
log "Локально:                     http://127.0.0.1:$ADMIN_PORT"
log "Логи: /tmp/kiosk-backend.log, /tmp/kiosk-admin.log"

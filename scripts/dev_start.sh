#!/usr/bin/env bash
# =============================================================================
# Kiosk Manager — локальный запуск для разработки (backend + admin).
# Запуск из каталога scripts/: bash scripts/dev_start.sh   (или ./dev_start.sh)
# Backend: uvicorn --reload на 127.0.0.1:8000; Admin: vite dev server на 5173.
# По умолчанию используется SQLite (./dev.db) — БД поднимать не нужно.
# Остановка обоих процессов по Ctrl+C (trap).
# =============================================================================
set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKEND_DIR="${REPO_ROOT}/backend"
ADMIN_DIR="${REPO_ROOT}/admin"

BACKEND_PORT="${BACKEND_PORT:-8000}"
ADMIN_PORT="${ADMIN_PORT:-5173}"

PIDS=()

cleanup() {
    echo
    echo "==> Останавливаю процессы…"
    for pid in "${PIDS[@]:-}"; do
        if [[ -n "${pid}" ]] && kill -0 "${pid}" 2>/dev/null; then
            kill "${pid}" 2>/dev/null || true
        fi
    done
    wait 2>/dev/null || true
    echo "==> Готово."
}
trap cleanup INT TERM EXIT

# --- Переменные окружения для dev ------------------------------------------------
export DATABASE_URL="${DATABASE_URL:-sqlite:///./dev.db}"
export MEDIA_ROOT="${MEDIA_ROOT:-${BACKEND_DIR}/media-dev}"
export JWT_SECRET="${JWT_SECRET:-dev-only-change-me}"
mkdir -p "${MEDIA_ROOT}"

# --- Выбор интерпретатора Python ---------------------------------------------------
if [[ -x "${BACKEND_DIR}/.venv/bin/python" ]]; then
    PY="${BACKEND_DIR}/.venv/bin/python"
    echo "==> Использую venv: ${PY}"
elif command -v python3 >/dev/null 2>&1; then
    PY="python3"
    echo "==> venv не найден, использую системный python3 (нуж установленный fastapi/uvicorn)"
else
    echo "ОШИБКА: не найден ни ${BACKEND_DIR}/.venv/bin/python, ни system python3." >&2
    exit 1
fi

# --- Запуск backend ------------------------------------------------------------------
echo "==> Запускаю backend: http://127.0.0.1:${BACKEND_PORT} (docs: /docs, health: /api/health)"
(
    cd "${BACKEND_DIR}"
    exec "${PY}" -m uvicorn app.main:app --reload --host 127.0.0.1 --port "${BACKEND_PORT}"
) &
PIDS+=("$!")

# --- Запуск admin ----------------------------------------------------------------------
if [[ ! -d "${ADMIN_DIR}" ]]; then
    echo "ОШИБКА: не найден каталог ${ADMIN_DIR} — админка недоступна." >&2
else
    pushd "${ADMIN_DIR}" >/dev/null
    if [[ ! -d node_modules ]]; then
        echo "==> node_modules нет — ставлю зависимости (npm install)"
        npm install
    fi
    echo "==> Запускаю admin (Vite): http://localhost:${ADMIN_PORT}"
    npm run dev -- --port "${ADMIN_PORT}" &
    PIDS+=("$!")
    popd >/dev/null
fi

echo
echo "=============================================================================="
echo " Dev-окружение запущено:"
echo "   Admin UI:  http://localhost:${ADMIN_PORT}"
echo "   API:       http://127.0.0.1:${BACKEND_PORT}/api/health"
echo "   Swagger:   http://127.0.0.1:${BACKEND_PORT}/docs"
echo "   БД (dev):  sqlite ${BACKEND_DIR}/dev.db"
echo " Остановка: Ctrl+C"
echo "=============================================================================="

wait

"""Kiosk Manager — FastAPI-приложение.

- CORS из настроек (CORS_ORIGINS);
- все роутеры с префиксом /api;
- ошибки ВСЕГДА в формате {"detail": "...", "code": "..."}
  (обработчики ниже нормализуют HTTPException, ошибки валидации
  и необработанные исключения);
- startup: mkdir MEDIA_ROOT.
"""
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import settings
from app.routers import (
    auth,
    client,
    clients,
    display,
    events,
    forms,
    health,
    kiosks,
    media,
    menu_items,
    presets,
    stats,
    users,
)
from app.routers.health import APP_VERSION

# Статус -> машинный код по умолчанию (SPEC/03-API.md).
# Статус -> машинный код по умолчанию (SPEC/03-API.md).
# Конкретный код может быть передан в detail как
# {"detail": ..., "code": ...} из самого роутера/сервиса.
DEFAULT_CODES = {
    400: "invalid_request",
    401: "invalid_credentials",
    403: "forbidden",
    404: "not_found",
    409: "conflict",
    413: "file_too_large",
    415: "unsupported_media_type",
    422: "validation_error",
}

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    os.makedirs(settings.MEDIA_ROOT, exist_ok=True)
    yield


app = FastAPI(
    title="Kiosk Manager", version=APP_VERSION, lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _error_response(status_code: int, detail: str, code: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"detail": detail, "code": code},
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(
    request: Request, exc: StarletteHTTPException
) -> JSONResponse:
    """Любая HTTPException -> {"detail", "code"}.

    Если detail уже dict с кодом (raised с конкретным кодом) —
    используем его; иначе код берётся из таблицы по статусу.
    """
    detail = exc.detail
    if isinstance(detail, dict) and "detail" in detail and "code" in detail:
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": str(detail["detail"]), "code": str(detail["code"])},
        )
    code = DEFAULT_CODES.get(exc.status_code, "error")
    return _error_response(exc.status_code, str(detail), code)


@app.exception_handler(RequestValidationError)
async def request_validation_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    """Ошибки Pydantic-валидации -> 422."""
    errors = exc.errors()
    message = "Validation failed"
    if errors:
        first = errors[0]
        location = ".".join(str(part) for part in first.get("loc", ()))
        message = f"Validation error: {first.get('msg', 'invalid request')}"
        if location:
            message = f"{message} ({location})"
    return _error_response(422, message, "validation_error")


@app.exception_handler(Exception)
async def unhandled_exception_handler(
    request: Request, exc: Exception
) -> JSONResponse:
    """Любое необработанное исключение -> 500 в формате проекта.

    Клиент не получает stack trace; подробности уходят в лог сервера.
    """
    logger.exception(
        "Unhandled exception on %s %s", request.method, request.url.path
    )
    return _error_response(500, "Internal server error", "internal_error")


app.include_router(health.router, prefix="/api")
app.include_router(auth.router, prefix="/api")
app.include_router(kiosks.router, prefix="/api")
app.include_router(presets.router, prefix="/api")
app.include_router(media.router, prefix="/api")
app.include_router(menu_items.router, prefix="/api")
app.include_router(client.router, prefix="/api")
app.include_router(clients.router, prefix="/api")
app.include_router(events.router, prefix="/api")
app.include_router(display.router, prefix="/api")
app.include_router(forms.router, prefix="/api")
app.include_router(users.router, prefix="/api")
app.include_router(stats.router, prefix="/api")

# Dev-fallback раздачи медиа: в проде /media отдаёт nginx (alias на
# MEDIA_ROOT, см. ADR-004 и nginx/kiosk-manager.conf), а этот mount
# нужен для локальной разработки и веб-вьюера без nginx. check_dir=False —
# каталог создаётся в lifespan, mount объявляется раньше.
app.mount(
    "/media",
    StaticFiles(directory=settings.MEDIA_ROOT, check_dir=False),
    name="media",
)

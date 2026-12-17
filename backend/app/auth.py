"""Безопасность: bcrypt-хэши, JWT (HS256), зависимости FastAPI.

JWT-claims: sub (id пользователя), type ('access' | 'refresh'), role.
Ошибки всегда в формате {"detail": ..., "code": ...} — HTTPException
с dict-detail, нормализует обработчик в app/main.py.
"""
import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from jose import ExpiredSignatureError, JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import Kiosk, User

DbSession = Annotated[Session, Depends(get_db)]

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(password: str) -> str:
    """bcrypt-хэш пароля."""
    return pwd_context.hash(password)


def verify_password(plain_password: str, password_hash: str) -> bool:
    try:
        return pwd_context.verify(plain_password, password_hash)
    except ValueError:
        return False


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code, detail={"detail": detail, "code": code}
    )


def _create_token(
    user_id: uuid.UUID, role: str, token_type: str, expires_delta: timedelta
) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "type": token_type,
        "role": role,
        "iat": now,
        "exp": now + expires_delta,
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALG)


def create_access_token(user: User) -> str:
    return _create_token(
        user.id, user.role, "access", timedelta(minutes=settings.ACCESS_TTL_MIN)
    )


def create_refresh_token(user: User) -> str:
    return _create_token(
        user.id, user.role, "refresh", timedelta(days=settings.REFRESH_TTL_DAYS)
    )


def decode_token(token: str, expected_type: str) -> dict:
    """Декодирует JWT; бросает 401 с кодами token_expired / invalid_credentials."""
    try:
        payload = jwt.decode(
            token, settings.JWT_SECRET, algorithms=[settings.JWT_ALG]
        )
    except ExpiredSignatureError:
        raise _error(401, "Token has expired", "token_expired")
    except JWTError:
        raise _error(401, "Invalid token", "invalid_credentials")
    if payload.get("type") != expected_type:
        raise _error(
            401,
            f"Expected {expected_type} token",
            "invalid_credentials",
        )
    return payload


def get_user_by_id(db: Session, payload: dict) -> User:
    """Пользователь из JWT-claims; 401 если не найден/невалиден sub."""
    try:
        user_id = uuid.UUID(str(payload.get("sub", "")))
    except (ValueError, TypeError):
        raise _error(401, "Invalid token subject", "invalid_credentials")
    user = db.get(User, user_id)
    if user is None:
        raise _error(401, "User not found", "invalid_credentials")
    return user


def get_current_user(request: Request, db: DbSession) -> User:
    """Bearer JWT из заголовка Authorization."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise _error(
            401,
            "Missing or malformed Authorization header",
            "invalid_credentials",
        )
    token = auth_header.split(" ", 1)[1].strip()
    payload = decode_token(token, "access")
    return get_user_by_id(db, payload)


def require_admin(user: Annotated[User, Depends(get_current_user)]) -> User:
    """Запись доступна только роли admin; viewer получает 403 forbidden."""
    if user.role != "admin":
        raise _error(403, "Admin role required", "forbidden")
    return user


# Роли админ-панели (чтение); запись — только admin (require_admin).
ADMIN_PANEL_ROLES = ("admin", "viewer")
# Роли веб-вьюера контента (страница display): только display и admin.
DISPLAY_ROLES = ("display", "admin")


def get_admin_panel_user(
    user: Annotated[User, Depends(get_current_user)],
) -> User:
    """Админ-панель: admin или viewer; роль display отклоняется (403).

    Отделяет админ-эндпоинты от веб-вьюера: пользователь с ролью display
    не имеет доступа к киоскам/пресетам/медиа/событиям (кроме своего
    пароля и display-эндпоинтов).
    """
    if user.role not in ADMIN_PANEL_ROLES:
        raise _error(403, "Admin panel access required", "forbidden")
    return user


def get_display_user(
    user: Annotated[User, Depends(get_current_user)],
) -> User:
    """Веб-вьюер контента: display или admin; прочие роли — 403."""
    if user.role not in DISPLAY_ROLES:
        raise _error(403, "Display access required", "forbidden")
    return user


def get_current_kiosk(request: Request, db: DbSession) -> Kiosk:
    """Аутентификация клиента по заголовку X-Kiosk-Token."""
    token = request.headers.get("X-Kiosk-Token", "").strip()
    if not token:
        raise _error(401, "Missing X-Kiosk-Token header", "invalid_credentials")
    kiosk = db.scalar(select(Kiosk).where(Kiosk.api_token == token))
    if kiosk is None:
        raise _error(401, "Invalid kiosk token", "invalid_credentials")
    return kiosk


CurrentUser = Annotated[User, Depends(get_current_user)]
AdminUser = Annotated[User, Depends(require_admin)]
AdminPanelUser = Annotated[User, Depends(get_admin_panel_user)]
DisplayUser = Annotated[User, Depends(get_display_user)]
CurrentKiosk = Annotated[Kiosk, Depends(get_current_kiosk)]

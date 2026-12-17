"""Эндпоинты авторизации: login, refresh, смена пароля.

POST /api/auth/login    — публичный, возвращает access/refresh/user.
POST /api/auth/refresh  — публичный, новый access по refresh-токену.
POST /api/auth/password — любой аутентифицированный меняет СВОЙ пароль;
                          неверный current_password -> 401 invalid_credentials.
"""
from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.auth import (
    CurrentUser,
    DbSession,
    create_access_token,
    create_refresh_token,
    decode_token,
    get_user_by_id,
    hash_password,
    verify_password,
)
from app.models import User
from app.schemas.auth import (
    AccessToken,
    LoginRequest,
    OkResponse,
    PasswordChangeRequest,
    RefreshRequest,
    TokenPair,
    UserOut,
)

router = APIRouter(prefix="/auth", tags=["auth"])


def _invalid_credentials(detail: str) -> HTTPException:
    return HTTPException(
        status_code=401,
        detail={"detail": detail, "code": "invalid_credentials"},
    )


@router.post("/login", response_model=TokenPair)
def login(body: LoginRequest, db: DbSession) -> TokenPair:
    user = db.scalar(select(User).where(User.username == body.username))
    if user is None or not verify_password(body.password, user.password_hash):
        raise _invalid_credentials("Invalid username or password")
    return TokenPair(
        access=create_access_token(user),
        refresh=create_refresh_token(user),
        user=UserOut.model_validate(user),
    )


@router.post("/refresh", response_model=AccessToken)
def refresh(body: RefreshRequest, db: DbSession) -> AccessToken:
    payload = decode_token(body.refresh, "refresh")
    user = get_user_by_id(db, payload)
    return AccessToken(access=create_access_token(user))


@router.post("/password", response_model=OkResponse)
def change_password(
    body: PasswordChangeRequest, user: CurrentUser, db: DbSession
) -> OkResponse:
    """Смена пароля текущего пользователя (любая роль)."""
    if not verify_password(body.current_password, user.password_hash):
        raise _invalid_credentials("Current password is incorrect")
    user.password_hash = hash_password(body.new_password)
    db.commit()
    return OkResponse()

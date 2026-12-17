"""CRUD пользователей (FEATURE-users-dashboard §1).

Доступ — ТОЛЬКО роль admin (AdminUser); viewer/display получают
403 forbidden. Ошибки в формате {"detail", "code"} через _error
(нормализует обработчик в app/main.py).

Защитные правила:
- нельзя удалить себя (400 invalid_request);
- нельзя удалить единственного admin (409 conflict);
- нельзя понизить единственного admin (409 conflict).
"""
import uuid

from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.auth import AdminUser, DbSession, hash_password
from app.models import User
from app.schemas.auth import OkResponse
from app.schemas.user import UserCreate, UserOut, UserUpdate

router = APIRouter(prefix="/users", tags=["users"])


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code, detail={"detail": detail, "code": code}
    )


def _get_user_or_404(db, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise _error(404, "User not found", "not_found")
    return user


def _count_admins(db) -> int:
    """Число пользователей с ролью admin."""
    return db.scalar(
        select(func.count()).select_from(User).where(User.role == "admin")
    )


@router.get("", response_model=list[UserOut])
def list_users(admin: AdminUser, db: DbSession) -> list[User]:
    """Список пользователей; password_hash никогда не отдаётся."""
    return list(db.scalars(select(User).order_by(User.created_at)).all())


@router.post("", response_model=UserOut)
def create_user(body: UserCreate, admin: AdminUser, db: DbSession) -> UserOut:
    """Создание пользователя; username уникален, пароль хэшируется."""
    username = body.username.strip()
    if not username:
        raise _error(422, "Username must not be empty", "validation_error")
    if db.scalar(select(User).where(User.username == username)) is not None:
        raise _error(
            409, f"Username '{username}' is already taken", "conflict"
        )
    user = User(
        username=username,
        password_hash=hash_password(body.password),
        role=body.role,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        # Параллельный запрос мог вставить то же имя между проверкой
        # и commit — UNIQUE-конфликт превращаем в 409, не 500.
        db.rollback()
        raise _error(
            409, f"Username '{username}' is already taken", "conflict"
        )
    db.refresh(user)
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: uuid.UUID, body: UserUpdate, admin: AdminUser, db: DbSession
) -> UserOut:
    """Смена роли и/или пароля; хотя бы одно поле обязательно."""
    user = _get_user_or_404(db, user_id)
    data = body.model_dump(exclude_unset=True)
    if not data:
        raise _error(
            422,
            "At least one of 'role' or 'password' is required",
            "validation_error",
        )
    for field in ("role", "password"):
        if field in data and data[field] is None:
            raise _error(
                422, f"Field '{field}' cannot be null", "validation_error"
            )
    if "role" in data:
        new_role = data["role"]
        # Единственный admin не может потерять роль: иначе система
        # останется без администратора.
        if (
            user.role == "admin"
            and new_role != "admin"
            and _count_admins(db) == 1
        ):
            raise _error(
                409, "Cannot demote the only admin user", "conflict"
            )
        user.role = new_role
    if "password" in data:
        user.password_hash = hash_password(data["password"])
    db.commit()
    db.refresh(user)
    return user


@router.delete("/{user_id}", response_model=OkResponse)
def delete_user(
    user_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> OkResponse:
    """Удаление пользователя; нельзя удалить себя или единственного admin."""
    user = _get_user_or_404(db, user_id)
    # Правило единственного admin проверяем раньше self-правила:
    # попытка удалить единственного admin (в т.ч. самого себя) -> 409.
    if user.role == "admin" and _count_admins(db) == 1:
        raise _error(
            409, "Cannot delete the only admin user", "conflict"
        )
    if user.id == admin.id:
        raise _error(
            400, "Cannot delete your own account", "invalid_request"
        )
    db.delete(user)
    try:
        db.commit()
    except IntegrityError:
        # На пользователя могут ссылаться presets.created_by и
        # media.uploaded_by (FK без ondelete): при активных ссылках
        # commit падает с IntegrityError. Превращаем в 409 conflict
        # (тот же паттерн, что у удаления медиа/киосков), а не 500.
        db.rollback()
        raise _error(
            409,
            "User is referenced by presets or media "
            "and cannot be deleted",
            "conflict",
        )
    return OkResponse()

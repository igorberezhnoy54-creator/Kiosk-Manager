"""Схемы управления пользователями (FEATURE-users-dashboard §1).

UserOut намеренно отделён от auth.UserOut (id/username/role в теле
логина): здесь добавлен created_at, пароль никогда не отдаётся.
"""
import uuid
from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

# Роль пользователя: admin (полный доступ), viewer (чтение админки),
# display (только веб-вьюер контента).
UserRole = Literal["admin", "viewer", "display"]


class UserOut(BaseModel):
    """Пользователь без пароля: id, username, role, created_at."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str
    role: str
    created_at: datetime


class UserCreate(BaseModel):
    """POST /api/users: username непустой, password >= 6, роль фиксирована."""

    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=6, max_length=255)
    role: UserRole


class UserUpdate(BaseModel):
    """PATCH /api/users/{id}: хотя бы одно поле (проверяется в роутере)."""

    role: Optional[UserRole] = None
    password: Optional[str] = Field(default=None, min_length=6, max_length=255)
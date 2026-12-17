"""Таблица users (SPEC/02-DATA-MODEL.md)."""
import uuid
from datetime import datetime

from sqlalchemy import String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, UTCDateTime, utcnow


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4
    )
    username: Mapped[str] = mapped_column(
        String(64), unique=True, nullable=False
    )
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    # 'admin' | 'viewer' | 'display'
    # display — только веб-вьюер контента (страница /display), без доступа
    # к админ-эндпоинтам (см. app/auth.py: AdminPanelUser / DisplayUser).
    role: Mapped[str] = mapped_column(
        String(16), nullable=False, default="viewer"
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, default=utcnow
    )

    def __repr__(self) -> str:
        return f"<User {self.username!r} role={self.role!r}>"

"""Таблица kiosks (SPEC/02-DATA-MODEL.md).

is_online = last_seen_at > now() - 90 секунд (вычисляется в свойстве).
"""
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy import ForeignKey, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, UTCDateTime, utcnow

# Окно «онлайн» в секундах (heartbeat раз в 30с, допуск 3 периода).
ONLINE_WINDOW_SECONDS = 90


class Kiosk(Base):
    __tablename__ = "kiosks"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    # 'windows' | 'android'
    type: Mapped[str] = mapped_column(String(16), nullable=False)
    serial: Mapped[Optional[str]] = mapped_column(
        String(128), unique=True, nullable=True
    )
    # X-Kiosk-Token; secrets.token_urlsafe(32)
    api_token: Mapped[Optional[str]] = mapped_column(
        String(128), unique=True, nullable=True
    )
    preset_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid,
        ForeignKey("presets.id", name="fk_kiosks_preset"),
        nullable=True,
    )
    last_seen_at: Mapped[Optional[datetime]] = mapped_column(
        UTCDateTime(), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, default=utcnow
    )

    preset = relationship("Preset")

    @property
    def is_online(self) -> bool:
        """Киоск онлайн, если last_seen_at > now() - 90 секунд."""
        if self.last_seen_at is None:
            return False
        last_seen = self.last_seen_at
        if last_seen.tzinfo is None:
            # SQLite отдаёт naive-датеваймы; храним их как UTC.
            last_seen = last_seen.replace(tzinfo=timezone.utc)
        return last_seen > (
            datetime.now(timezone.utc)
            - timedelta(seconds=ONLINE_WINDOW_SECONDS)
        )

    def __repr__(self) -> str:
        return f"<Kiosk {self.name!r} type={self.type!r}>"

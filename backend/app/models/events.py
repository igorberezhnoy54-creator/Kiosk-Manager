"""Таблица kiosk_events (SPEC/02-DATA-MODEL.md).

id — bigserial (BigInteger autoincrement; на SQLite рендерится
в INTEGER PRIMARY KEY через with_variant).
Индекс: kiosk_events(kiosk_id, created_at DESC).
"""
import uuid
from datetime import datetime
from typing import Any, Dict

from sqlalchemy import (
    BigInteger,
    ForeignKey,
    Index,
    Integer,
    String,
    Uuid,
    desc,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, JSONType, UTCDateTime, utcnow

_BIG_PK = BigInteger().with_variant(Integer, "sqlite")


class KioskEvent(Base):
    __tablename__ = "kiosk_events"
    __table_args__ = (
        Index(
            "ix_kiosk_events_kiosk_id_created_at",
            "kiosk_id",
            desc("created_at"),
        ),
    )

    id: Mapped[int] = mapped_column(
        _BIG_PK, primary_key=True, autoincrement=True
    )
    kiosk_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("kiosks.id", name="fk_kiosk_events_kiosk", ondelete="CASCADE"),
        nullable=False,
    )
    # 'heartbeat' | 'activate' | 'error' | 'preset_loaded' | ...
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    payload: Mapped[Dict[str, Any]] = mapped_column(
        JSONType, nullable=False, default=dict
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, default=utcnow
    )

    def __repr__(self) -> str:
        return f"<KioskEvent {self.event_type!r} kiosk={self.kiosk_id}>"

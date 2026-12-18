"""Таблица presets (SPEC/02-DATA-MODEL.md)."""
import uuid
from datetime import datetime
from typing import Any, Dict, Optional

from sqlalchemy import (
    Boolean,
    ForeignKey,
    String,
    Text,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, JSONType, UTCDateTime, utcnow


class Preset(Base):
    __tablename__ = "presets"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # 'landscape' | 'portrait'
    orientation: Mapped[str] = mapped_column(String(16), nullable=False)
    # {"cols": N, "rows": N}
    grid: Mapped[Dict[str, Any]] = mapped_column(JSONType, nullable=False)
    is_template: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    created_by: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid,
        ForeignKey("users.id", name="fk_presets_created_by"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
    )

    slots = relationship(
        "Slot",
        back_populates="preset",
        cascade="all, delete-orphan",
        order_by="Slot.row, Slot.col",
    )
    # Страницы пресета (FEATURE-pages.md): экраны с собственными слотами
    # и таймером автопереключения; порядок — position.
    pages = relationship(
        "Page",
        back_populates="preset",
        cascade="all, delete-orphan",
        order_by="Page.position",
    )

    def __repr__(self) -> str:
        return f"<Preset {self.name!r} {self.orientation}>"

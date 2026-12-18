"""Таблица pages (FEATURE-pages.md): страницы пресета.

Страница — самостоятельный экран пресета: собственные слоты + таймер
автопереключения duration_sec (секунды; 0 — автопереключение выключено).
Клиенты переключают страницы по таймеру, по завершении видео текущей
страницы и по клику кнопки (действие goto_page); с последней страницы
возврат к первой (цикл). Порядок страниц — position.
"""
import uuid
from datetime import datetime

from sqlalchemy import ForeignKey, Integer, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, UTCDateTime, utcnow


class Page(Base):
    __tablename__ = "pages"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4
    )
    preset_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("presets.id", name="fk_pages_preset", ondelete="CASCADE"),
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    # Таймер автопереключения страницы, секунды; 0 — выключен.
    duration_sec: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0
    )
    # Порядок страницы в пресете (0 — первая).
    position: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0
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

    preset = relationship("Preset", back_populates="pages")
    slots = relationship(
        "Slot",
        back_populates="page",
        cascade="all, delete-orphan",
        order_by="Slot.order_idx",
    )

    def __repr__(self) -> str:
        return (
            f"<Page {self.name!r} pos={self.position} "
            f"duration_sec={self.duration_sec}>"
        )

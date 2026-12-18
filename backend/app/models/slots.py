"""Таблица slots (SPEC/02-DATA-MODEL.md, FEATURE-freeform-editor.md §1).

UNIQUE (preset_id, row, col) — индекс uq_slots_preset_row_col
(создаётся в миграции 0001 и в __table_args__ ниже).

Free-form позиционирование (миграция 0003): x/y/width/height —
проценты 0-100 относительно канваса (NULL для legacy grid-слотов),
z_index — порядок слоя. row/col стали NULLABLE: у free-form слотов
row/col = NULL; в SQL несколько NULL в UNIQUE-индексе не конфликтуют,
поэтому в пресете может быть любое число свободных элементов.
"""
import uuid
from typing import Any, Dict, Optional

from sqlalchemy import (
    ForeignKey,
    Float,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base, JSONType


class Slot(Base):
    __tablename__ = "slots"
    __table_args__ = (
        UniqueConstraint(
            "preset_id", "row", "col", name="uq_slots_preset_row_col"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4
    )
    preset_id: Mapped[uuid.UUID] = mapped_column(
        Uuid,
        ForeignKey("presets.id", name="fk_slots_preset", ondelete="CASCADE"),
        nullable=False,
    )
    # Grid-координаты (0-based); NULL для free-form слотов.
    row: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    col: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # Free-form: проценты 0-100 канваса; NULL для legacy grid-слотов.
    x: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    y: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    width: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    height: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    # Порядок слоя (больше = выше); 0 по умолчанию.
    z_index: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0
    )
    # 'url' | 'image' | 'video' | 'text' | 'html'
    type: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[Dict[str, Any]] = mapped_column(JSONType, nullable=False)
    order_idx: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Страница пресета, к которой относится слот (FEATURE-pages.md,
    # миграция 0007). NULL — легаси-слоты до миграции: приложение
    # относит их к первой странице.
    page_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid,
        ForeignKey("pages.id", name="fk_slots_page", ondelete="CASCADE"),
        nullable=True,
    )

    preset = relationship("Preset", back_populates="slots")
    page = relationship("Page", back_populates="slots")

    def __repr__(self) -> str:
        if self.x is not None or self.y is not None:
            pos = f"({self.x},{self.y})"
        else:
            pos = f"({self.row},{self.col})"
        return f"<Slot preset={self.preset_id} {pos} {self.type}>"

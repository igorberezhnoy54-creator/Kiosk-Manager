"""Таблица menu_items (FEATURE-widgets-menu.md §3) — меню столовой.

Одна общая «меню-доска»; категории — свободный текст внутри записей.
Индекс (category, position) — сортировка блюд внутри категории.
Связь идёт ОТ menu_items К media (фото блюда), не наоборот: удаление
записи не ломает медиа, а удаление медиа, на которое ссылается блюдо,
запрещено роутером медиа (409 conflict).
"""
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, UTCDateTime, utcnow


class MenuItem(Base):
    __tablename__ = "menu_items"
    __table_args__ = (
        Index("ix_menu_items_category_position", "category", "position"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4
    )
    # Напр. «Первое», «Супы», «Напитки».
    category: Mapped[str] = mapped_column(String(64), nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    # Рубли, 2 знака.
    price: Mapped[Decimal] = mapped_column(
        Numeric(10, 2), nullable=False, default=0
    )
    # Есть ли в наличии сегодня.
    is_available: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    # Показывать ли цену этой позиции на меню-доске (по-позиционное
    # скрытие цены).
    show_price: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    # Порядок сортировки внутри категории.
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Фото блюда: FK -> media.id, NULL если фото нет.
    image_media_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid,
        ForeignKey("media.id", name="fk_menu_items_image_media"),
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

    def __repr__(self) -> str:
        return f"<MenuItem {self.category!r} {self.name!r}>"
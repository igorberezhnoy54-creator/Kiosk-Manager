"""Схемы меню столовой (FEATURE-widgets-menu.md §3).

price — float в API (Numeric(10,2) в БД). image_url вычисляется
роутером/сервисом: "/media/<filename>" если image_media_id задан
и медиа существует, иначе null.
"""
import uuid
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


# Колонка price — numeric(10,2) (DATA_MODEL.md, миграция 0002): 8 знаков
# до запятой и 2 после. Значения вне диапазона колонки отклоняются 422:
# на PostgreSQL INSERT упал бы с DataError (не IntegrityError — 500),
# на SQLite inf сохранялся и отдавался в ответе как price: null.
PRICE_MIN = -99999999.99
PRICE_MAX = 99999999.99

# Колонка position — Integer: вне 32-битного диапазона INSERT упал бы
# с необработанным 500 (OverflowError на SQLite / DataError на
# PostgreSQL); отклоняем на валидации (422), как и price выше.
POSITION_MIN = -(2**31)
POSITION_MAX = 2**31 - 1


class MenuItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    category: str
    name: str
    description: Optional[str]
    price: float
    is_available: bool
    show_price: bool
    position: int
    image_media_id: Optional[uuid.UUID]
    image_url: Optional[str]
    created_at: datetime
    updated_at: datetime


class MenuItemCreate(BaseModel):
    """POST /api/menu-items: category и name обязательны и непусты."""

    category: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=128)
    description: Optional[str] = None
    price: float = Field(default=0, ge=PRICE_MIN, le=PRICE_MAX)
    is_available: bool = True
    show_price: bool = True
    position: int = Field(
        default=0, ge=POSITION_MIN, le=POSITION_MAX
    )
    image_media_id: Optional[uuid.UUID] = None


class MenuItemUpdate(BaseModel):
    """PATCH: применяются только переданные поля.

    Nullable-поля (description, image_media_id) можно очистить явным
    null; явный null для не-NULL-полей отклоняет роутер (422).
    """

    category: Optional[str] = Field(default=None, min_length=1, max_length=64)
    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    description: Optional[str] = None
    price: Optional[float] = Field(default=None, ge=PRICE_MIN, le=PRICE_MAX)
    is_available: Optional[bool] = None
    show_price: Optional[bool] = None
    position: Optional[int] = Field(
        default=None, ge=POSITION_MIN, le=POSITION_MAX
    )
    image_media_id: Optional[uuid.UUID] = None

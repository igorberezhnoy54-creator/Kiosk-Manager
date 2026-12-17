"""Схемы клиентских эндпоинтов (SPEC/03-API.md, раздел Клиент)."""
import uuid
from datetime import datetime
from typing import Any, Dict, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class ActivateRequest(BaseModel):
    kiosk_id: Optional[uuid.UUID] = None
    serial: Optional[str] = None
    app_version: Optional[str] = None
    platform: Optional[Literal["windows", "android"]] = None


class ClientPresetInfo(BaseModel):
    """Блок preset в ответе клиента (без description/created_by)."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    orientation: str
    grid: Dict[str, Any]
    updated_at: datetime


class ClientSlot(BaseModel):
    """Слот в payload клиента/веб-вьюера.

    Free-form (FEATURE-freeform-editor.md §2-§3): x/y/width/height —
    проценты 0-100 канваса, z_index — слой; для legacy grid-слотов
    x/y/width/height = null и позиционирование идёт по row/col.
    """

    row: Optional[int]
    col: Optional[int]
    x: Optional[float]
    y: Optional[float]
    width: Optional[float]
    height: Optional[float]
    z_index: int
    type: str
    content: Dict[str, Any]


class ClientMedia(BaseModel):
    id: uuid.UUID
    # Отдача медиа — на nginx: /media/<filename>
    url: str
    mime: str


class ClientPresetPayload(BaseModel):
    """GET /api/client/preset."""

    preset: Optional[ClientPresetInfo]
    slots: list[ClientSlot]
    media: list[ClientMedia]


class ActivateResponse(BaseModel):
    api_token: str
    preset: Optional[ClientPresetInfo]


class HeartbeatRequest(BaseModel):
    app_version: Optional[str] = None
    uptime_sec: int = 0


class ClientEventRequest(BaseModel):
    event_type: str = Field(min_length=1, max_length=32)
    payload: Dict[str, Any] = Field(default_factory=dict)

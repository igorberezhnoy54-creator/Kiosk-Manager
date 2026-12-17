"""Схемы киосков (SPEC/03-API.md, раздел Киоски)."""
import uuid
from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

KioskType = Literal["windows", "android"]


class KioskCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    type: KioskType
    serial: Optional[str] = Field(default=None, max_length=128)
    preset_id: Optional[uuid.UUID] = None


class KioskUpdate(BaseModel):
    """PATCH: любое из полей; применяются только переданные."""

    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    type: Optional[KioskType] = None
    serial: Optional[str] = Field(default=None, max_length=128)
    preset_id: Optional[uuid.UUID] = None


class KioskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    type: str
    serial: Optional[str]
    api_token: Optional[str]
    preset_id: Optional[uuid.UUID]
    last_seen_at: Optional[datetime]
    # Вычисляется в модели: last_seen_at > now() - 90s
    is_online: bool
    created_at: datetime


class RotateTokenResponse(BaseModel):
    api_token: str

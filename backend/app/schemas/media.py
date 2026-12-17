"""Схемы медиа (SPEC/03-API.md, раздел Медиа)."""
import uuid
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict


class MediaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    filename: str
    original_name: str
    mime_type: str
    size_bytes: int
    # Относительный путь от media root; nginx раздаёт /media/<filename>
    path: str
    # Публичный URL файла: "/media/<filename>" (вычисляется в модели).
    url: str
    uploaded_by: Optional[uuid.UUID]
    created_at: datetime

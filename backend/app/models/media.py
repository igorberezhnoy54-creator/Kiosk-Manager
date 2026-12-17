"""Таблица media (SPEC/02-DATA-MODEL.md).

Физические файлы лежат в <MEDIA_ROOT>/<filename>; nginx раздаёт их
по /media/<filename>. В БД — только метаданные.
"""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import BigInteger, ForeignKey, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, UTCDateTime, utcnow


class Media(Base):
    __tablename__ = "media"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4
    )
    # Имя файла на диске: uuid4().hex + ext
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    # Относительный путь от media root (== filename).
    path: Mapped[str] = mapped_column(String(512), nullable=False)
    uploaded_by: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid,
        ForeignKey("users.id", name="fk_media_uploaded_by"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, default=utcnow
    )

    @property
    def url(self) -> str:
        """Публичный URL: раздаётся nginx по /media/<filename>."""
        return f"/media/{self.filename}"

    def __repr__(self) -> str:
        return f"<Media {self.filename!r} {self.mime_type!r}>"

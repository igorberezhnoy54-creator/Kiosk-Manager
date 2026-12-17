"""Таблица form_submissions (FEATURE-interactive-screens.md §3).

Ответы форм, заполняемых посетителями на киосках. form_id — БЕЗ FK:
слот формы может измениться, ответы сохраняются как история.
preset_id — FK -> presets (ON DELETE SET NULL): контекст, в каком
пресете собран ответ; может быть NULL (публичная отправка без
контекста пресета).

Индекс (form_id, created_at DESC) — выборка ответов формы от свежих
к старым; создаётся миграцией 0004 (и дублируется здесь, чтобы
Base.metadata.create_all давал ту же схему).
"""
import uuid
from datetime import datetime
from typing import Any, Dict, Optional

from sqlalchemy import (
    ForeignKey,
    Index,
    String,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base, JSONType, UTCDateTime, utcnow


class FormSubmission(Base):
    __tablename__ = "form_submissions"
    __table_args__ = (
        Index(
            "ix_form_submissions_form_id_created_at",
            "form_id",
            text("created_at DESC"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid, primary_key=True, default=uuid.uuid4
    )
    # Стабильный id формы (slot content.form_id); БЕЗ FK — история
    # ответов переживает изменение/удаление слота формы.
    form_id: Mapped[uuid.UUID] = mapped_column(Uuid, nullable=False)
    # Контекст пресета; NULL допустим (отправка без знания пресета).
    preset_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        Uuid,
        ForeignKey(
            "presets.id",
            name="fk_form_submissions_preset",
            ondelete="SET NULL",
        ),
        nullable=True,
    )
    # {field_id: value, ...}
    data: Mapped[Dict[str, Any]] = mapped_column(JSONType, nullable=False)
    # Снимок определения формы на момент отправки (миграция 0006):
    # заголовок + поля [{id, label, type}]. Сохраняются, чтобы таблица
    # ответов рендерила заголовки-вопросы даже если пресет/слот формы
    # позже изменён или удалён. NULL у легаси-ответов (fallback — живой
    # обход слотов при выборке).
    form_title: Mapped[Optional[str]] = mapped_column(
        String(255), nullable=True
    )
    form_fields: Mapped[Optional[list]] = mapped_column(
        JSONType, nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), nullable=False, default=utcnow
    )

    def __repr__(self) -> str:
        return f"<FormSubmission form={self.form_id} preset={self.preset_id}>"
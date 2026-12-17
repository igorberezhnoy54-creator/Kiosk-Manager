"""Схемы форм и ответов (FEATURE-interactive-screens.md §3)."""
import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel


class FormSubmitRequest(BaseModel):
    """POST /api/forms/{form_id}/submit: {data: {field_id: value, ...}}.

    data — объект; не-объект (список/строка/отсутствует) -> 422
    validation_error через штатный обработчик.
    """

    data: Dict[str, Any]


class FormSubmissionItem(BaseModel):
    """Элемент списка GET /api/forms/submissions."""

    id: uuid.UUID
    form_id: uuid.UUID
    preset_id: Optional[uuid.UUID]
    # Имя пресета через LEFT JOIN (NULL, если пресет удалён/не задан).
    preset_name: Optional[str]
    data: Dict[str, Any]
    created_at: datetime


class FormFieldDef(BaseModel):
    """Описание поля формы — для заголовков-вопросов в таблице ответов."""

    id: str
    label: str
    type: str


class FormDef(BaseModel):
    """Определение формы по form_id: заголовок + поля (id/label/type)."""

    title: str
    fields: List[FormFieldDef]


class SubmissionsResponse(BaseModel):
    """GET /api/forms/submissions: {items, forms}.

    forms — map form_id (str) -> определение формы (title + fields). Это
    позволяет фронтенду рендерить ответы таблицей, где в заголовках
    колонок — вопросы формы (метки полей), а не сырые uuid.
    """

    items: List[FormSubmissionItem]
    forms: Dict[str, FormDef]
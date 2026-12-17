"""Схемы скачивания клиентских приложений (admin)."""
from typing import List

from pydantic import BaseModel


class ClientDownload(BaseModel):
    """Одно клиентское приложение, доступное для скачивания.

    kind: "installer" — готовый устанавливаемый пакет; "source" — исходный
    код (требует сборки на машине пользователя, см. notes).
    """

    platform: str
    label: str
    version: str
    filename: str
    kind: str
    size: int
    notes: str


class ClientListResponse(BaseModel):
    """GET /api/clients."""

    clients: List[ClientDownload]

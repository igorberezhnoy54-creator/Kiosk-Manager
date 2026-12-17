"""Роутеры приложения (подключаются в app/main.py с префиксом /api)."""
from app.routers import (
    auth,
    client,
    events,
    health,
    kiosks,
    media,
    presets,
    stats,
    users,
)

__all__ = [
    "auth",
    "client",
    "events",
    "health",
    "kiosks",
    "media",
    "presets",
    "stats",
    "users",
]

"""Схемы дашборда (FEATURE-users-dashboard §2)."""
import uuid
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel


class KioskStats(BaseModel):
    """Киоски: общее число и онлайн (last_seen_at > now() - 90с)."""

    total: int
    online: int


class RecentEvent(BaseModel):
    """Событие для дашборда; kiosk_name — из джойна с kiosks (null,
    если киоск удалён)."""

    id: int
    kiosk_id: Optional[uuid.UUID] = None
    event_type: str
    kiosk_name: Optional[str] = None
    created_at: datetime


class StatsOut(BaseModel):
    """Полный ответ GET /api/stats."""

    kiosks: KioskStats
    presets: int
    menu_items: int
    media: int
    users: int
    form_submissions: int
    templates: int
    events_24h: int
    errors_24h: int
    recent_events: List[RecentEvent]
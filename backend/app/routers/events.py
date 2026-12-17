"""События киосков: GET /api/events с фильтрами (админка, Logs).

Чтение — любой аутентифицированный (admin и viewer).
"""
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Query

from app.auth import AdminPanelUser, DbSession
from app.models import KioskEvent
from sqlalchemy import select

router = APIRouter(prefix="/events", tags=["events"])


def _as_utc(value: Optional[datetime]) -> Optional[datetime]:
    """Нормализует границу диапазона к UTC.

    Naive-значения считаем UTC; значения со смещением переводим в UTC.
    SQLite хранит naive-UTC и сравнивает строково, поэтому aware-дата
    с не-UTC смещением (например, +05:00) без нормализации сдвигала
    бы выборку на несколько часов.
    """
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


@router.get("")
def list_events(
    db: DbSession,
    user: AdminPanelUser,
    kiosk_id: Optional[uuid.UUID] = Query(default=None),
    event_type: Optional[str] = Query(default=None),
    from_ts: Optional[datetime] = Query(default=None, alias="from"),
    to_ts: Optional[datetime] = Query(default=None, alias="to"),
    limit: int = Query(default=100, ge=1, le=1000),
) -> list[dict]:
    from_ts = _as_utc(from_ts)
    to_ts = _as_utc(to_ts)
    stmt = select(KioskEvent)
    if kiosk_id is not None:
        stmt = stmt.where(KioskEvent.kiosk_id == kiosk_id)
    if event_type:
        stmt = stmt.where(KioskEvent.event_type == event_type)
    if from_ts is not None:
        stmt = stmt.where(KioskEvent.created_at >= from_ts)
    if to_ts is not None:
        stmt = stmt.where(KioskEvent.created_at <= to_ts)
    stmt = stmt.order_by(
        KioskEvent.created_at.desc(), KioskEvent.id.desc()
    ).limit(limit)
    rows = db.scalars(stmt).all()
    return [
        {
            "id": event.id,
            "kiosk_id": event.kiosk_id,
            "event_type": event.event_type,
            "payload": event.payload,
            "created_at": event.created_at,
        }
        for event in rows
    ]

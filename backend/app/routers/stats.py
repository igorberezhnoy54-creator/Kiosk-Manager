"""Дашборд: GET /api/stats (FEATURE-users-dashboard §2).

Доступ — admin + viewer (AdminPanelUser); display получает 403.
online-окно и логика — те же, что у Kiosk.is_online
(ONLINE_WINDOW_SECONDS из app/models/kiosks.py).
"""
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter
from sqlalchemy import func, select

from app.auth import AdminPanelUser, DbSession
from app.models import (
    FormSubmission,
    Kiosk,
    KioskEvent,
    Media,
    MenuItem,
    Preset,
    User,
)
from app.models.kiosks import ONLINE_WINDOW_SECONDS
from app.schemas.stats import KioskStats, RecentEvent, StatsOut

router = APIRouter(prefix="/stats", tags=["stats"])

# Сколько последних событий отдаём (новые сверху).
RECENT_EVENTS_LIMIT = 10
# Окно «событий за 24 ч».
EVENTS_WINDOW = timedelta(hours=24)


def _count(db, model) -> int:
    return db.scalar(select(func.count()).select_from(model))


@router.get("", response_model=StatsOut)
def get_stats(db: DbSession, user: AdminPanelUser) -> StatsOut:
    """Обзор системы: счётчики сущностей + события за 24 ч + последние."""
    now = datetime.now(timezone.utc)
    online_cutoff = now - timedelta(seconds=ONLINE_WINDOW_SECONDS)
    events_cutoff = now - EVENTS_WINDOW

    kiosks_online = db.scalar(
        select(func.count())
        .select_from(Kiosk)
        .where(Kiosk.last_seen_at > online_cutoff)
    )

    events_24h = db.scalar(
        select(func.count())
        .select_from(KioskEvent)
        .where(KioskEvent.created_at >= events_cutoff)
    )
    errors_24h = db.scalar(
        select(func.count())
        .select_from(KioskEvent)
        .where(
            KioskEvent.created_at >= events_cutoff,
            KioskEvent.event_type == "error",
        )
    )

    # Интерактивные экраны (FEATURE-interactive-screens): ответы форм и
    # число пресетов-шаблонов (is_template) — для дашборда «Обзор».
    form_submissions_count = _count(db, FormSubmission)
    templates_count = db.scalar(
        select(func.count())
        .select_from(Preset)
        .where(Preset.is_template.is_(True))
    )

    # Последние события с именем киоска; outerjoin — киоск мог быть
    # удалён (kiosk_name тогда null).
    recent_rows = db.execute(
        select(KioskEvent, Kiosk.name)
        .outerjoin(Kiosk, KioskEvent.kiosk_id == Kiosk.id)
        .order_by(
            KioskEvent.created_at.desc(), KioskEvent.id.desc()
        )
        .limit(RECENT_EVENTS_LIMIT)
    ).all()
    recent_events = [
        RecentEvent(
            id=event.id,
            kiosk_id=event.kiosk_id,
            event_type=event.event_type,
            kiosk_name=kiosk_name,
            created_at=event.created_at,
        )
        for event, kiosk_name in recent_rows
    ]

    return StatsOut(
        kiosks=KioskStats(
            total=_count(db, Kiosk), online=kiosks_online
        ),
        presets=_count(db, Preset),
        menu_items=_count(db, MenuItem),
        media=_count(db, Media),
        users=_count(db, User),
        form_submissions=form_submissions_count,
        templates=templates_count,
        events_24h=events_24h,
        errors_24h=errors_24h,
        recent_events=recent_events,
    )
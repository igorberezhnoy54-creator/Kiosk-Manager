"""Клиентские эндпоинты (SPEC/03-API.md, раздел Клиент).

activate — публичный (первая активация ещё без X-Kiosk-Token).
preset/heartbeat/events — аутентификация по X-Kiosk-Token.
preset/{preset_id} — загрузка произвольного пресета по id под
kiosk-token (навигация goto_preset, FEATURE-interactive-screens.md §1).
"""
import secrets
import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.auth import CurrentKiosk, DbSession
from app.models import Kiosk, KioskEvent, Preset
from app.schemas.auth import OkResponse
from app.schemas.menu import MenuItemOut
from app.schemas.client import (
    ActivateRequest,
    ActivateResponse,
    ClientEventRequest,
    ClientPresetPayload,
    HeartbeatRequest,
)
from app.services import menu_service
from app.services.preset_service import (
    build_client_preset,
    build_preset_payload,
)

router = APIRouter(prefix="/client", tags=["client"])


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code, detail={"detail": detail, "code": code}
    )


@router.post("/activate", response_model=ActivateResponse)
def activate(body: ActivateRequest, db: DbSession) -> ActivateResponse:
    """Активация киоска.

- kiosk_id найден по БД; либо (если kiosk_id не задан) — по serial;
- передан serial и не совпадает с записью -> 409 conflict;
- api_token пуст ИЛИ kiosk_id не задан -> генерируется новый токен;
- пишется событие 'activate';
- возвращается {"api_token", "preset": <формат client/preset>}.
"""
    kiosk = None
    if body.kiosk_id is not None:
        kiosk = db.get(Kiosk, body.kiosk_id)
        if kiosk is None:
            raise _error(404, "Kiosk not found", "not_found")
    elif body.serial:
        kiosk = db.scalar(select(Kiosk).where(Kiosk.serial == body.serial))
        if kiosk is None:
            raise _error(404, "Kiosk not found", "not_found")
    else:
        raise _error(
            400, "kiosk_id or serial is required", "invalid_request"
        )

    if body.serial is not None and (kiosk.serial or "") != body.serial:
        raise _error(
            409, "Serial does not match the kiosk record", "conflict"
        )

    if kiosk.api_token is None or body.kiosk_id is None:
        kiosk.api_token = secrets.token_urlsafe(32)

    db.add(
        KioskEvent(
            kiosk_id=kiosk.id,
            event_type="activate",
            payload={
                "serial": kiosk.serial,
                "app_version": body.app_version,
                "platform": body.platform,
            },
        )
    )
    db.commit()
    db.refresh(kiosk)

    preset_payload = build_client_preset(db, kiosk)
    return ActivateResponse(
        api_token=kiosk.api_token, preset=preset_payload["preset"]
    )


@router.get("/preset", response_model=ClientPresetPayload)
def get_preset(kiosk: CurrentKiosk, db: DbSession) -> ClientPresetPayload:
    """Текущий пресет киоска: {preset, slots, media}."""
    return build_client_preset(db, kiosk)


@router.get("/preset/{preset_id}", response_model=ClientPresetPayload)
def get_preset_by_id(
    preset_id: uuid.UUID, kiosk: CurrentKiosk, db: DbSession
) -> ClientPresetPayload:
    """Пресет по id: тот же payload {preset, slots, media}, что и
    /client/preset, но для указанного пресета (переход goto_preset).
    404, если пресет не найден.
    """
    preset = db.get(Preset, preset_id)
    if preset is None:
        raise _error(404, "Preset not found", "not_found")
    return build_preset_payload(db, preset)


@router.post("/heartbeat", response_model=OkResponse)
def heartbeat(
    body: HeartbeatRequest, kiosk: CurrentKiosk, db: DbSession
) -> OkResponse:
    """Обновляет kiosks.last_seen_at."""
    kiosk.last_seen_at = datetime.now(timezone.utc)
    db.commit()
    return OkResponse()


@router.post("/events", response_model=OkResponse)
def post_event(
    body: ClientEventRequest, kiosk: CurrentKiosk, db: DbSession
) -> OkResponse:
    """Пишет событие в kiosk_events."""
    db.add(
        KioskEvent(
            kiosk_id=kiosk.id, event_type=body.event_type, payload=body.payload
        )
    )
    db.commit()
    return OkResponse()


@router.get("/menu-items", response_model=list[MenuItemOut])
def get_menu_items(
    kiosk: CurrentKiosk,
    db: DbSession,
    category: Optional[str] = None,
) -> list[MenuItemOut]:
    """Блюда для виджета `menu` у нативных клиентов (Windows/Android).

    Аналог GET /api/display/menu-items (тот — для сессии веб-вьюера);
    здесь доступ по X-Kiosk-Token. query `category` — опциональный
    фильтр по категории.
    """
    items = menu_service.list_menu_items(db, category)
    return [menu_service.menu_item_out(db, item) for item in items]

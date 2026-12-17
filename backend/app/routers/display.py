"""Веб-вьюер контента (страница display): список пресетов и payload.

Доступ: роли display и admin (DisplayUser); viewer отклоняется (403).
Только чтение — создание/изменение пресетов недоступно этой роли.

Payload пресета идентичен GET /api/client/preset: {preset, slots, media},
поэтому веб-рендер переиспользует ту же логику, что и клиенты.

Список блюд меню столовой (GET /menu-items) питает виджет `menu`
(FEATURE-widgets-menu.md §3–§4): тот же формат элемента, что и в
админ-эндпоинте /api/menu-items.
"""
import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException
from sqlalchemy import select

from app.auth import DbSession, DisplayUser
from app.models import Preset
from app.schemas.client import ClientPresetInfo, ClientPresetPayload
from app.schemas.menu import MenuItemOut
from app.services import menu_service
from app.services.preset_service import build_preset_payload

router = APIRouter(prefix="/display", tags=["display"])


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code, detail={"detail": detail, "code": code}
    )


@router.get("/presets", response_model=list[ClientPresetInfo])
def list_presets(db: DbSession, user: DisplayUser) -> list[Preset]:
    """Список пресетов для вьюера: id, name, orientation, grid, updated_at."""
    return list(db.scalars(select(Preset).order_by(Preset.name)).all())


@router.get("/presets/{preset_id}", response_model=ClientPresetPayload)
def get_preset_content(
    preset_id: uuid.UUID, db: DbSession, user: DisplayUser
) -> ClientPresetPayload:
    """Payload для рендера пресета: {preset, slots, media}."""
    preset = db.get(Preset, preset_id)
    if preset is None:
        raise _error(404, "Preset not found", "not_found")
    return build_preset_payload(db, preset)


@router.get("/menu-items", response_model=list[MenuItemOut])
def list_menu_items(
    db: DbSession,
    user: DisplayUser,
    category: Optional[str] = None,
) -> list[MenuItemOut]:
    """Список блюд для интерактивного меню (виджет `menu`).

    Доступ: роли display и admin; viewer — 403. query category — опц.
    """
    items = menu_service.list_menu_items(db, category)
    return [menu_service.menu_item_out(db, item) for item in items]

"""Сборка клиентского пресета: {preset, slots, media}.

Используется в GET /api/client/preset и POST /api/client/activate.
Медиа в ответе — только файлы, на которые ссылаются слоты image/video
и slideshow (media_ids): {"id", "url": "/media/<filename>", "mime"}.
Слайд-шоу рендерит картинки именно из media[] по media_id
(FEATURE-widgets-menu.md §1), поэтому его ссылки включаются в выборку.
"""
import uuid
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Kiosk, Media, Preset, Slot

_MEDIA_SLOT_TYPES = ("image", "video")
# Слоты с массивом media_id в content (FEATURE-widgets-menu.md §1).
_SLIDESHOW_SLOT_TYPE = "slideshow"


def _parse_uuid(value: Any) -> Optional[uuid.UUID]:
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError):
        return None


def _collect_referenced_media_ids(slots: List[Slot]) -> List[uuid.UUID]:
    """Id медиа, на которые ссылаются слоты image/video/slideshow.

    Порядок появления сохраняется, дубликаты отсеиваются. Невалидные
    uuid (в т.ч. не-строки) молча пропускаются — рендер просто не найдёт
    такой файл в media[].
    """
    referenced: List[uuid.UUID] = []
    seen: set = set()

    def _add(value: Any) -> None:
        media_id = _parse_uuid(value)
        if media_id is not None and media_id not in seen:
            seen.add(media_id)
            referenced.append(media_id)

    for slot in slots:
        content = slot.content or {}
        if slot.type in _MEDIA_SLOT_TYPES:
            _add(content.get("media_id"))
        elif slot.type == _SLIDESHOW_SLOT_TYPE:
            media_ids = content.get("media_ids")
            if isinstance(media_ids, list):
                for raw_id in media_ids:
                    _add(raw_id)
    return referenced


def build_client_preset(db: Session, kiosk: Kiosk) -> Dict[str, Any]:
    """Payload пресета, назначенного киоску (GET /api/client/preset)."""
    preset: Optional[Preset] = None
    if kiosk.preset_id is not None:
        preset = db.get(Preset, kiosk.preset_id)
    return build_preset_payload(db, preset)


def build_preset_payload(
    db: Session, preset: Optional[Preset]
) -> Dict[str, Any]:
    """Собирает {preset, slots, media} для произвольного пресета.

    Используется клиентским эндпоинтом (через build_client_preset) и
    веб-вьюером контента (GET /api/display/presets/{id}). Медиа — только
    файлы, на которые ссылаются image/video- и slideshow-слоты.
    """
    if preset is None:
        return {"preset": None, "slots": [], "media": []}

    slots = db.scalars(
        select(Slot)
        .where(Slot.preset_id == preset.id)
        .order_by(Slot.row, Slot.col)
    ).all()

    # collect media ids referenced by image/video/slideshow slots
    referenced_ids = _collect_referenced_media_ids(slots)

    media_items: List[Dict[str, Any]] = []
    if referenced_ids:
        rows = db.scalars(
            select(Media)
            .where(Media.id.in_(referenced_ids))
            .order_by(Media.created_at)
        ).all()
        for item in rows:
            media_items.append(
                {
                    "id": item.id,
                    "url": f"/media/{item.filename}",
                    "mime": item.mime_type,
                }
            )

    return {
        "preset": {
            "id": preset.id,
            "name": preset.name,
            "orientation": preset.orientation,
            "grid": preset.grid,
            "updated_at": preset.updated_at,
        },
        "slots": [
            {
                "row": slot.row,
                "col": slot.col,
                # Free-form (FEATURE-freeform-editor.md §2): null для
                # legacy grid-слотов; рендер использует сеточный фолбэк.
                "x": slot.x,
                "y": slot.y,
                "width": slot.width,
                "height": slot.height,
                "z_index": slot.z_index,
                "type": slot.type,
                "content": slot.content or {},
            }
            for slot in slots
        ],
        "media": media_items,
    }

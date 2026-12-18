"""Сборка клиентского пресета: {preset, pages, slots, media}.

Используется в GET /api/client/preset и POST /api/client/activate.
pages (FEATURE-pages.md) — все страницы пресета со слотами и таймером
автопереключения (duration_sec, 0 — выключен). Верхний slots/media
сохранены для обратной совместимости с клиентами ниже 1.2.0: slots —
слоты первой страницы, media — объединение по всем страницам. Медиа —
только файлы, на которые ссылаются слоты image/video и slideshow
(media_ids): {"id", "url": "/media/<filename>", "mime"}.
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
    """Собирает {preset, pages, slots, media} для произвольного пресета.

    pages (FEATURE-pages.md) — все страницы пресета: имя, таймер
    автопереключения (duration_sec, сек.; 0 — выключен) и слоты.
    Верхний slots/media — обратная совместимость с клиентами ниже
    1.2.0 (slots = слоты первой страницы, media — объединение по всем
    страницам). Используется клиентским эндпоинтом (через
    build_client_preset) и веб-вьюером контента (GET
    /api/display/presets/{id}).
    """
    if preset is None:
        return {"preset": None, "pages": [], "slots": [], "media": []}

    pages_out: List[Dict[str, Any]] = []
    all_slots: List[Slot] = []
    if preset.pages:
        for page in preset.pages:
            page_slots = list(page.slots)
            all_slots.extend(page_slots)
            pages_out.append(
                {
                    "id": page.id,
                    "name": page.name,
                    "duration_sec": page.duration_sec,
                    "slots": [_slot_dict(slot) for slot in page_slots],
                }
            )
    else:
        # Дед-путь: пресет без страниц (аномалия данных) — все слоты
        # одной страницей, чтобы клиент что-то показывал.
        legacy_slots = list(
            db.scalars(
                select(Slot)
                .where(Slot.preset_id == preset.id)
                .order_by(Slot.order_idx)
            ).all()
        )
        all_slots = legacy_slots
        pages_out.append(
            {
                "id": None,
                "name": "Страница 1",
                "duration_sec": 0,
                "slots": [_slot_dict(slot) for slot in legacy_slots],
            }
        )

    # collect media ids referenced by image/video/slideshow slots
    referenced_ids = _collect_referenced_media_ids(all_slots)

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
        "pages": pages_out,
        "slots": pages_out[0]["slots"] if pages_out else [],
        "media": media_items,
    }


def _slot_dict(slot: Slot) -> Dict[str, Any]:
    """Слот для клиентского/веб-payload (формат как у верхнего slots)."""
    return {
        "row": slot.row,
        "col": slot.col,
        # Free-form (FEATURE-freeform-editor.md §2): null для legacy
        # grid-слотов; рендер использует сеточный фолбэк.
        "x": slot.x,
        "y": slot.y,
        "width": slot.width,
        "height": slot.height,
        "z_index": slot.z_index,
        "type": slot.type,
        "content": slot.content or {},
    }

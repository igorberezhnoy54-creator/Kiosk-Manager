"""Пресеты-шаблоны для фичи «интерактивные экраны»
(FEATURE-interactive-screens.md §2).

Идемпотентно по name: шаблон создаётся, только если пресета с таким
именем ещё нет. Все шаблоны метятся is_template=True.

Импортируется из scripts/seed.py (после того, как тот добавил корень
backend/ в sys.path).
"""
import uuid
from typing import Any, Dict, List

from sqlalchemy import select

from app.models import Preset, Slot, User

MENU_TEMPLATE_NAME = "Шаблон: Меню столовой"
SCHEDULE_TEMPLATE_NAME = "Шаблон: Расписание"
NAVIGATION_TEMPLATE_NAME = "Шаблон: Навигация"
ANNOUNCEMENTS_TEMPLATE_NAME = "Шаблон: Доска объявлений"

# Слот-спецификация: ключи row/col ИЛИ x/y/width/height/z_index
# (free-form, FEATURE-freeform-editor.md), type и content обязательны.
SlotSpec = Dict[str, Any]


def _ensure_template(
    db,
    admin: User,
    name: str,
    orientation: str,
    grid: Dict[str, int],
    slots: List[SlotSpec],
) -> Preset:
    """Создаёт шаблон (is_template=True), если нет по имени."""
    preset = db.scalar(select(Preset).where(Preset.name == name))
    if preset is not None:
        print(f"Template '{name}' already exists — skip.")
        return preset
    preset = Preset(
        id=uuid.uuid4(),
        name=name,
        description="Шаблон экрана (seed.py, FEATURE-interactive-screens.md §2).",
        orientation=orientation,
        grid=grid,
        is_template=True,
        created_by=admin.id,
    )
    db.add(preset)
    for order_idx, slot in enumerate(slots):
        db.add(
            Slot(
                id=uuid.uuid4(),
                preset_id=preset.id,
                row=slot.get("row"),
                col=slot.get("col"),
                x=slot.get("x"),
                y=slot.get("y"),
                width=slot.get("width"),
                height=slot.get("height"),
                z_index=slot.get("z_index", 0),
                type=slot["type"],
                content=slot["content"],
                order_idx=order_idx,
            )
        )
    db.commit()
    db.refresh(preset)
    print(f"Created template '{name}' ({orientation}).")
    return preset


def _menu_template(db, admin: User) -> Preset:
    """«Шаблон: Меню столовой»: portrait, title + menu-виджет."""
    return _ensure_template(
        db,
        admin,
        MENU_TEMPLATE_NAME,
        "portrait",
        {"cols": 1, "rows": 1},
        [
            {
                "x": 0.0,
                "y": 0.0,
                "width": 100.0,
                "height": 14.0,
                "z_index": 1,
                "type": "text",
                "content": {
                    "text": "Меню столовой",
                    "size": "xl",
                    "align": "center",
                },
            },
            {
                "x": 0.0,
                "y": 16.0,
                "width": 100.0,
                "height": 84.0,
                "z_index": 0,
                "type": "menu",
                "content": {},
            },
        ],
    )


def _schedule_template(db, admin: User) -> Preset:
    """«Шаблон: Расписание»: landscape, text-слоты-строки."""
    return _ensure_template(
        db,
        admin,
        SCHEDULE_TEMPLATE_NAME,
        "landscape",
        {"cols": 2, "rows": 2},
        [
            {
                "row": 0,
                "col": 0,
                "type": "text",
                "content": {
                    "text": "Расписание звонков",
                    "size": "xl",
                    "align": "center",
                },
            },
            {
                "row": 0,
                "col": 1,
                "type": "text",
                "content": {
                    "text": "Пн–Пт: уроки 8:30 – 15:30",
                    "size": "m",
                    "align": "left",
                },
            },
            {
                "row": 1,
                "col": 0,
                "type": "text",
                "content": {
                    "text": "1–4 уроки: 8:30 – 12:15",
                    "size": "m",
                    "align": "left",
                },
            },
            {
                "row": 1,
                "col": 1,
                "type": "text",
                "content": {
                    "text": "Перемены: 5–10 минут",
                    "size": "m",
                    "align": "left",
                },
            },
        ],
    )


def _navigation_template(db, admin: User, menu_preset: Preset) -> Preset:
    """«Шаблон: Навигация»: title + button goto_preset/open_url + text.

    goto_preset ссылается на «Шаблон: Меню столовой» (создан ранее в
    этом же seed-прогоне; при повторном запуске — найденный по имени).
    """
    return _ensure_template(
        db,
        admin,
        NAVIGATION_TEMPLATE_NAME,
        "landscape",
        {"cols": 3, "rows": 2},
        [
            {
                "row": 0,
                "col": 0,
                "type": "text",
                "content": {
                    "text": "Навигация",
                    "size": "xl",
                    "align": "center",
                },
            },
            {
                "row": 0,
                "col": 1,
                "type": "button",
                "content": {
                    "text": "Меню столовой",
                    "action_type": "goto_preset",
                    "preset_id": str(menu_preset.id),
                    "style": {"bg": "#2f6f4f", "color": "#ffffff"},
                },
            },
            {
                "row": 0,
                "col": 2,
                "type": "button",
                "content": {
                    "text": "Сайт школы",
                    "action_type": "open_url",
                    "url": "https://example.com",
                },
            },
            {
                "row": 1,
                "col": 0,
                "type": "text",
                "content": {
                    "text": "Корпус А: 1–4 этажи",
                    "size": "m",
                    "align": "left",
                },
            },
            {
                "row": 1,
                "col": 1,
                "type": "text",
                "content": {
                    "text": "Схема этажей — на сайте школы",
                    "size": "m",
                    "align": "left",
                },
            },
            {
                "row": 1,
                "col": 2,
                "type": "text",
                "content": {
                    "text": "Библиотека — кабинет 205",
                    "size": "m",
                    "align": "left",
                },
            },
        ],
    )


def _announcements_template(db, admin: User) -> Preset:
    """«Шаблон: Доска объявлений»: landscape, ticker + text."""
    return _ensure_template(
        db,
        admin,
        ANNOUNCEMENTS_TEMPLATE_NAME,
        "landscape",
        {"cols": 2, "rows": 1},
        [
            {
                "row": 0,
                "col": 0,
                "type": "ticker",
                "content": {
                    "texts": [
                        "Внимание: ремонт в столовой с 10:00 до 12:00",
                        "Сбор на линейку во дворе в 8:30",
                        "Родительское собрание — четверг, 18:00",
                    ]
                },
            },
            {
                "row": 0,
                "col": 1,
                "type": "text",
                "content": {
                    "text": "Доска объявлений",
                    "size": "l",
                    "align": "center",
                },
            },
        ],
    )


def ensure_template_presets(db, admin: User) -> None:
    """Создаёт все четыре шаблона (идемпотентно по name)."""
    menu = _menu_template(db, admin)
    _schedule_template(db, admin)
    _navigation_template(db, admin, menu)
    _announcements_template(db, admin)
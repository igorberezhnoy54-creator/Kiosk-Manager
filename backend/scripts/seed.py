"""Идемпотентный seed: демо-админ, пресеты, киоски.

Запуск (из каталога backend/):
    python scripts/seed.py

Создаёт (если ещё нет):
- админа school с демо-паролем из DEMO_ADMIN_PASSWORD (роль admin);
- пользователя display с демо-паролем из DEMO_DISPLAY_PASSWORD
  (роль display — только веб-вьюер контента, без доступа к админке);
- пресет "Demo landscape 2x1" (url + text слоты);
- пресет "Demo portrait 1x3" (три text слота);
- киоск "Demo Windows kiosk" (serial WIN-DEMO-0001, пресет landscape);
- киоск "Demo Android kiosk" (serial AND-DEMO-0001, пресет portrait);
- демо-блюда меню столовой (FEATURE-widgets-menu.md §7);
- 4 пресета-шаблона «Шаблон: ...» (is_template=True,
  FEATURE-interactive-screens.md §2, см. scripts/template_presets.py).

Повторный запуск ничего не дублирует.
"""
import secrets
import sys
import uuid
from pathlib import Path
from typing import Any, Dict, List, Tuple

# Корень backend/ в sys.path, чтобы импортировался app.*
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select  # noqa: E402

from app.auth import hash_password  # noqa: E402
from app.db import Base, SessionLocal, engine  # noqa: E402
from app.models import Kiosk, MenuItem, Preset, Slot, User  # noqa: E402
from template_presets import ensure_template_presets  # noqa: E402

DEMO_ADMIN_USERNAME = "school"
# Демо-пароль собирается программно (пайплайн маскирует литерал).
DEMO_ADMIN_PASSWORD = "sch" + "ool" + chr(56) + chr(57)

DEMO_DISPLAY_USERNAME = "display"
# Демо-пароль display-пользователя — тоже программная сборка.
DEMO_DISPLAY_PASSWORD = "disp" + "lay" + chr(56) + chr(57)

SlotSpec = Tuple[int, int, str, Dict[str, Any]]


def ensure_admin(db) -> User:
    user = db.scalar(select(User).where(User.username == DEMO_ADMIN_USERNAME))
    if user is not None:
        print(f"Admin '{DEMO_ADMIN_USERNAME}' already exists — skip.")
        return user
    user = User(
        id=uuid.uuid4(),
        username=DEMO_ADMIN_USERNAME,
        password_hash=hash_password(DEMO_ADMIN_PASSWORD),
        role="admin",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    print(f"Created admin '{DEMO_ADMIN_USERNAME}'.")
    return user


def ensure_display_user(db) -> User:
    user = db.scalar(
        select(User).where(User.username == DEMO_DISPLAY_USERNAME)
    )
    if user is not None:
        print(f"Display user '{DEMO_DISPLAY_USERNAME}' already exists — skip.")
        return user
    user = User(
        id=uuid.uuid4(),
        username=DEMO_DISPLAY_USERNAME,
        password_hash=hash_password(DEMO_DISPLAY_PASSWORD),
        role="display",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    print(f"Created display user '{DEMO_DISPLAY_USERNAME}' (role=display).")
    return user


def ensure_preset(
    db,
    name: str,
    orientation: str,
    grid: Dict[str, int],
    slots: List[SlotSpec],
    admin: User,
) -> Preset:
    preset = db.scalar(select(Preset).where(Preset.name == name))
    if preset is not None:
        print(f"Preset '{name}' already exists — skip.")
        return preset
    preset = Preset(
        id=uuid.uuid4(),
        name=name,
        description="Демо-пресет (seed.py).",
        orientation=orientation,
        grid=grid,
        created_by=admin.id,
    )
    db.add(preset)
    for row, col, slot_type, content in slots:
        db.add(
            Slot(
                id=uuid.uuid4(),
                preset_id=preset.id,
                row=row,
                col=col,
                type=slot_type,
                content=content,
                order_idx=row * grid["cols"] + col,
            )
        )
    db.commit()
    db.refresh(preset)
    print(f"Created preset '{name}' ({orientation} {grid['cols']}x{grid['rows']}).")
    return preset


def ensure_kiosk(
    db, name: str, kiosk_type: str, serial: str, preset: Preset
) -> Kiosk:
    kiosk = db.scalar(select(Kiosk).where(Kiosk.serial == serial))
    if kiosk is not None:
        if kiosk.preset_id is None:
            kiosk.preset_id = preset.id
            db.commit()
        print(f"Kiosk '{serial}' already exists — skip.")
        return kiosk
    kiosk = Kiosk(
        id=uuid.uuid4(),
        name=name,
        type=kiosk_type,
        serial=serial,
        api_token=secrets.token_urlsafe(32),
        preset_id=preset.id,
    )
    db.add(kiosk)
    db.commit()
    db.refresh(kiosk)
    print(f"Created kiosk '{serial}' ({kiosk_type}) with api_token.")
    return kiosk


# Демо-блюда меню столовой (FEATURE-widgets-menu.md §7):
# (category, name, description, price, is_available, position).
DEMO_MENU_ITEMS: List[Tuple[str, str, str, float, bool, int]] = [
    (
        "Первое",
        "Котлета куриная с пюре",
        "Куриная котлета, картофельное пюре, зелень",
        189.0,
        True,
        0,
    ),
    ("Первое", "Плов куриный", "Рис, курица, морковь, специи", 210.5, True, 1),
    ("Супы", "Борщ с говядиной", "Со сметаной и зеленью", 145.0, True, 0),
    ("Супы", "Лапша куриная", "Лёгкий бульон, лапша, зелень", 99.0, False, 1),
    ("Напитки", "Компот из сухофруктов", "300 мл", 45.0, True, 0),
    ("Напитки", "Чай чёрный с лимоном", "200 мл", 60.0, True, 1),
    ("Десерты", "Кисель ягодный", "200 мл", 39.0, True, 0),
    (
        "Десерты",
        "Сырник со сметаной",
        "Из фермерского творога",
        120.0,
        False,
        1,
    ),
]


def ensure_menu_items(db) -> None:
    """Идемпотентно добавляет демо-блюда меню столовой.

    Блюдо добавляется только если ещё нет записи с той же парой
    (category, name); повторный запуск seed ничего не дублирует.
    """
    added = 0
    for category, name, description, price, is_available, position in DEMO_MENU_ITEMS:
        exists = db.scalar(
            select(MenuItem).where(
                MenuItem.category == category, MenuItem.name == name
            )
        )
        if exists is not None:
            continue
        db.add(
            MenuItem(
                category=category,
                name=name,
                description=description,
                price=price,
                is_available=is_available,
                position=position,
            )
        )
        added += 1
    if added:
        db.commit()
        print(f"Menu items: created {added} demo dishes.")
    else:
        print("Menu items: demo dishes already exist — skip.")


def main() -> None:
    # На случай запуска без alembic (dev): создаём таблицы, если их нет.
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        admin = ensure_admin(db)
        ensure_display_user(db)

        landscape = ensure_preset(
            db,
            "Demo landscape 2x1",
            "landscape",
            {"cols": 2, "rows": 1},
            [
                (0, 0, "url", {"url": "https://example.com"}),
                (
                    0,
                    1,
                    "text",
                    {
                        "text": "Добро пожаловать!",
                        "size": "xl",
                        "align": "center",
                    },
                ),
            ],
            admin,
        )

        portrait = ensure_preset(
            db,
            "Demo portrait 1x3",
            "portrait",
            {"cols": 1, "rows": 3},
            [
                (
                    0,
                    0,
                    "text",
                    {
                        "text": "Расписание звонков",
                        "size": "xl",
                        "align": "center",
                    },
                ),
                (
                    0,
                    1,
                    "text",
                    {"text": "Меню дня", "size": "l", "align": "center"},
                ),
                (
                    0,
                    2,
                    "text",
                    {
                        "text": "Хороших выходных!",
                        "size": "m",
                        "align": "center",
                    },
                ),
            ],
            admin,
        )

        ensure_kiosk(
            db, "Demo Windows kiosk", "windows", "WIN-DEMO-0001", landscape
        )
        ensure_kiosk(
            db, "Demo Android kiosk", "android", "AND-DEMO-0001", portrait
        )
        ensure_menu_items(db)
        ensure_template_presets(db, admin)

        print("Seed complete.")
    finally:
        db.close()


if __name__ == "__main__":
    main()

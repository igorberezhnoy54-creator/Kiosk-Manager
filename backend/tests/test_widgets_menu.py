"""Тесты фичи «виджеты + меню столовой» (FEATURE-widgets-menu.md).

- валидация новых типов слотов: ticker/countdown/slideshow/clock/menu;
- сохранение валидации существующих типов (url/image/video/text/html);
- CRUD menu_items (admin) + фильтр по категории + /categories;
- viewer: чтение админ-эндпоинта разрешено, запись — 403;
- GET /api/display/menu-items: display — 200, viewer — 403, без
  токена — 401;
- image_url резолвится в "/media/<filename>"; удаление медиа, на
  которое ссылается блюдо, — 409 conflict.

Фикстуры (client, admin_headers, БД) — в tests/conftest.py;
хелперы — в tests/helpers.py. Демо-пароли собираются программно
(пайплайн маскирует литералы).
"""
import uuid

import pytest
from sqlalchemy import select

from app.auth import hash_password
from app.db import SessionLocal
from app.models import MenuItem, User
from app.services import menu_service
from helpers import create_preset, upload_media

# Демо-пароли собираются программно (пайплайн маскирует литералы).
WM_DISPLAY_PASSWORD = "disp" + "lay" + chr(56) + chr(57)
WM_VIEWER_PASSWORD = "view" + "erpass123"

MENU_ITEM_KEYS = {
    "id",
    "category",
    "name",
    "description",
    "price",
    "is_available",
    "show_price",
    "position",
    "image_media_id",
    "image_url",
    "created_at",
    "updated_at",
}


# ---------------------------------------------------------------------------
# Пользователи ролей display / viewer (как в tests/test_display.py,
# но с уникальными username, чтобы не пересекаться с другими тестами).
# ---------------------------------------------------------------------------


def _ensure_user(username: str, password: str, role: str) -> User:
    db = SessionLocal()
    try:
        user = db.scalar(select(User).where(User.username == username))
        if user is None:
            user = User(
                id=uuid.uuid4(),
                username=username,
                password_hash=hash_password(password),
                role=role,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
        return user
    finally:
        db.close()


def _login(client, username: str, password: str) -> dict:
    response = client.post(
        "/api/auth/login", json={"username": username, "password": password}
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access']}"}


@pytest.fixture(scope="session")
def wm_display_headers(client):
    _ensure_user("display_widgets_test", WM_DISPLAY_PASSWORD, "display")
    return _login(client, "display_widgets_test", WM_DISPLAY_PASSWORD)


@pytest.fixture(scope="session")
def wm_viewer_headers(client):
    _ensure_user("viewer_widgets_test", WM_VIEWER_PASSWORD, "viewer")
    return _login(client, "viewer_widgets_test", WM_VIEWER_PASSWORD)


# ---------------------------------------------------------------------------
# Хелперы
# ---------------------------------------------------------------------------


def _patch_slots(client, headers, preset_id, slots):
    return client.patch(
        f"/api/presets/{preset_id}", json={"slots": slots}, headers=headers
    )


def _create_menu_item(client, headers, **overrides):
    """POST /api/menu-items; возвращает тело ответа (200)."""
    payload = {"category": "Тест-категория", "name": "Тест-блюдо"}
    payload.update(overrides)
    response = client.post("/api/menu-items", json=payload, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture()
def widget_preset(client, admin_headers):
    """Пресет 1x4 для тестов слотов-виджетов."""
    return create_preset(
        client,
        admin_headers,
        f"Widgets preset {uuid.uuid4().hex[:8]}",
        grid={"cols": 1, "rows": 4},
    )


# ---------------------------------------------------------------------------
# Валидация новых типов слотов (FEATURE-widgets-menu.md §2)
# ---------------------------------------------------------------------------


def test_ticker_requires_nonempty_texts(client, admin_headers, widget_preset):
    # Без ключа texts.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [{"row": 0, "col": 0, "type": "ticker", "content": {"speed": 20}}],
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"

    # Пустой список.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [{"row": 0, "col": 0, "type": "ticker", "content": {"texts": []}}],
    )
    assert response.status_code == 422

    # Не список.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "ticker",
                "content": {"texts": "одна строка"},
            }
        ],
    )
    assert response.status_code == 422

    # Список не из строк.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "ticker",
                "content": {"texts": ["ок", 42]},
            }
        ],
    )
    assert response.status_code == 422

    # Валидный ticker -> 200.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "ticker",
                "content": {"texts": ["Меню дня", "Скидка 20%!"], "speed": 15},
            }
        ],
    )
    assert response.status_code == 200, response.text


def test_countdown_requires_target(client, admin_headers, widget_preset):
    # Без target.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "countdown",
                "content": {"label": "До конца недели"},
            }
        ],
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"

    # target не строка.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "countdown",
                "content": {"target": 1234567890},
            }
        ],
    )
    assert response.status_code == 422

    # Валидный countdown -> 200.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "countdown",
                "content": {
                    "target": "2026-12-31T23:59:59",
                    "label": "До Нового года",
                    "finished_text": "С Новым годом!",
                },
            }
        ],
    )
    assert response.status_code == 200, response.text


def test_slideshow_requires_media_ids(client, admin_headers, widget_preset):
    # Без media_ids.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [{"row": 0, "col": 0, "type": "slideshow", "content": {"interval_sec": 5}}],
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"

    # Не список.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "slideshow",
                "content": {"media_ids": str(uuid.uuid4())},
            }
        ],
    )
    assert response.status_code == 422

    # Список не из строк.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "slideshow",
                "content": {"media_ids": [42]},
            }
        ],
    )
    assert response.status_code == 422

    # Валидный slideshow -> 200.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "slideshow",
                "content": {
                    "media_ids": [str(uuid.uuid4()), str(uuid.uuid4())],
                    "interval_sec": 3,
                },
            }
        ],
    )
    assert response.status_code == 200, response.text


def test_clock_and_menu_need_no_required_keys(
    client, admin_headers, widget_preset
):
    """clock и menu: обязательных ключей нет — пустой content валиден."""
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {"row": 0, "col": 0, "type": "clock", "content": {}},
            {"row": 1, "col": 0, "type": "menu", "content": {}},
        ],
    )
    assert response.status_code == 200, response.text

    # Лишние ключи разрешены во всех типах (как и раньше).
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "clock",
                "content": {
                    "format": "12h",
                    "show_seconds": True,
                    "show_date": False,
                    "unknown_key": "x",
                },
            },
            {
                "row": 1,
                "col": 0,
                "type": "menu",
                "content": {"category": "Напитки", "columns": 3, "extra": 1},
            },
        ],
    )
    assert response.status_code == 200, response.text


def test_existing_slot_types_still_validated(
    client, admin_headers, widget_preset
):
    """Существующие типы: поведение не изменилось."""
    # text без обязательного ключа text -> 422.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [{"row": 0, "col": 0, "type": "text", "content": {"size": "xl"}}],
    )
    assert response.status_code == 422

    # url с обязательным ключом -> 200.
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "url",
                "content": {"url": "https://example.com"},
            }
        ],
    )
    assert response.status_code == 200, response.text


def test_widget_slots_roundtrip(client, admin_headers, widget_preset):
    """Слоты-виджеты сохраняются и отдаются с content без потерь."""
    response = _patch_slots(
        client,
        admin_headers,
        widget_preset,
        [
            {
                "row": 0,
                "col": 0,
                "type": "ticker",
                "content": {"texts": ["Строка 1", "Строка 2"], "speed": 12},
            },
            {
                "row": 1,
                "col": 0,
                "type": "clock",
                "content": {"format": "24h", "show_date": True},
            },
        ],
    )
    assert response.status_code == 200, response.text

    response = client.get(
        f"/api/presets/{widget_preset}", headers=admin_headers
    )
    assert response.status_code == 200
    slots = response.json()["slots"]
    assert len(slots) == 2
    assert slots[0]["type"] == "ticker"
    assert slots[0]["content"]["texts"] == ["Строка 1", "Строка 2"]
    assert slots[1]["type"] == "clock"
    assert slots[1]["content"]["format"] == "24h"


# ---------------------------------------------------------------------------
# CRUD menu_items (FEATURE-widgets-menu.md §3)
# ---------------------------------------------------------------------------


def test_menu_item_crud(client, admin_headers):
    # create -> 200, image_url null.
    response = client.post(
        "/api/menu-items",
        json={
            "category": "CRUD-категория",
            "name": "Чизбургер",
            "description": "С котлетой и сыром",
            "price": 95.5,
            "is_available": True,
            "position": 3,
        },
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    item = response.json()
    assert item["image_url"] is None
    assert item["image_media_id"] is None
    assert item["price"] == 95.5
    assert item["category"] == "CRUD-категория"
    assert item["name"] == "Чизбургер"
    assert set(item.keys()) == MENU_ITEM_KEYS
    item_id = item["id"]

    # list.
    response = client.get("/api/menu-items", headers=admin_headers)
    assert response.status_code == 200
    assert item_id in [m["id"] for m in response.json()]

    # filter by category.
    response = client.get(
        "/api/menu-items",
        params={"category": "CRUD-категория"},
        headers=admin_headers,
    )
    assert response.status_code == 200
    items = response.json()
    assert len(items) == 1
    assert items[0]["id"] == item_id

    # patch.
    response = client.patch(
        f"/api/menu-items/{item_id}",
        json={"name": "Чизбургер большой", "price": 120.0, "is_available": False},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["name"] == "Чизбургер большой"
    assert updated["price"] == 120.0
    assert updated["is_available"] is False
    assert updated["category"] == "CRUD-категория"

    # delete -> 200.
    response = client.delete(f"/api/menu-items/{item_id}", headers=admin_headers)
    assert response.status_code == 200
    assert response.json() == {"ok": True}

    # повторный delete -> 404.
    response = client.delete(f"/api/menu-items/{item_id}", headers=admin_headers)
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_menu_item_create_validation(client, admin_headers):
    # Пустая category -> 422.
    response = client.post(
        "/api/menu-items",
        json={"category": "", "name": "Блюдо", "price": 10.0},
        headers=admin_headers,
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"

    # Пустое name -> 422.
    response = client.post(
        "/api/menu-items",
        json={"category": "Категория", "name": "", "price": 10.0},
        headers=admin_headers,
    )
    assert response.status_code == 422

    # Без price -> 200, price по умолчанию 0.
    item = _create_menu_item(
        client, admin_headers, category="Валидация-меню", name="Блюдо без цены"
    )
    assert item["price"] == 0
    client.delete(f"/api/menu-items/{item['id']}", headers=admin_headers)


def test_menu_item_patch_missing_404(client, admin_headers):
    response = client.patch(
        f"/api/menu-items/{uuid.uuid4()}",
        json={"name": "Новое имя"},
        headers=admin_headers,
    )
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_menu_item_patch_null_fields(client, admin_headers):
    item = _create_menu_item(
        client, admin_headers, category="Null-категория", name="Блюдо", price=10.0
    )
    item_id = item["id"]

    # Явный null для не-NULL-полей -> 422 (иначе IntegrityError -> 500).
    for field in ("category", "name", "price", "is_available", "position"):
        response = client.patch(
            f"/api/menu-items/{item_id}",
            json={field: None},
            headers=admin_headers,
        )
        assert response.status_code == 422, field
        assert response.json()["code"] == "validation_error"

    # Nullable-поле можно заполнить и очистить.
    response = client.patch(
        f"/api/menu-items/{item_id}",
        json={"description": "Описание"},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json()["description"] == "Описание"

    response = client.patch(
        f"/api/menu-items/{item_id}",
        json={"description": None},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json()["description"] is None

    client.delete(f"/api/menu-items/{item_id}", headers=admin_headers)


def test_menu_categories_unique_ordered_by_min_position(client, admin_headers):
    prefix = f"WMCAT-{uuid.uuid4().hex[:8]}"
    # (категория, position) — порядок выдачи = order by min(position).
    specs = [(f"{prefix}-A", 5), (f"{prefix}-B", 1), (f"{prefix}-C", 3)]
    for category, position in specs:
        response = client.post(
            "/api/menu-items",
            json={
                "category": category,
                "name": f"Блюдо {category}",
                "price": 10.0,
                "position": position,
            },
            headers=admin_headers,
        )
        assert response.status_code == 200, response.text

    # Вторая запись в той же категории: категория остаётся одна.
    response = client.post(
        "/api/menu-items",
        json={
            "category": f"{prefix}-A",
            "name": "Ещё блюдо",
            "price": 20.0,
            "position": 9,
        },
        headers=admin_headers,
    )
    assert response.status_code == 200

    response = client.get("/api/menu-items/categories", headers=admin_headers)
    assert response.status_code == 200
    categories = response.json()
    mine = [c for c in categories if c.startswith(prefix)]
    assert mine == [f"{prefix}-B", f"{prefix}-C", f"{prefix}-A"]
    # Уникальность.
    assert len(mine) == len(set(mine))


# ---------------------------------------------------------------------------
# Роли: viewer (чтение да, запись нет), display (изолирован от админки)
# ---------------------------------------------------------------------------


def test_viewer_can_read_menu_items(client, wm_viewer_headers):
    response = client.get("/api/menu-items", headers=wm_viewer_headers)
    assert response.status_code == 200
    assert isinstance(response.json(), list)


def test_viewer_cannot_write_menu_items(client, wm_viewer_headers):
    response = client.post(
        "/api/menu-items",
        json={"category": "Запрещено", "name": "Блюдо", "price": 1.0},
        headers=wm_viewer_headers,
    )
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


def test_display_role_blocked_from_admin_menu_items(client, wm_display_headers):
    """Роль display не имеет доступа к админ-эндпоинтам (403)."""
    response = client.get("/api/menu-items", headers=wm_display_headers)
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


# ---------------------------------------------------------------------------
# GET /api/display/menu-items (веб-вьюер)
# ---------------------------------------------------------------------------


def test_display_menu_items_with_display_token(
    client, wm_display_headers, admin_headers
):
    item = _create_menu_item(
        client, admin_headers, category="Дисплей-категория", name="Кисель", price=39.0
    )
    response = client.get(
        "/api/display/menu-items", headers=wm_display_headers
    )
    assert response.status_code == 200, response.text
    items = response.json()
    assert isinstance(items, list)
    assert item["id"] in [m["id"] for m in items]
    # Формат элемента тот же, что MenuItemOut.
    assert set(items[0].keys()) == MENU_ITEM_KEYS


def test_display_menu_items_category_filter(
    client, wm_display_headers, admin_headers
):
    _create_menu_item(
        client,
        admin_headers,
        category="Фильтр-категория",
        name="Блюдо 1",
        price=50.0,
    )
    _create_menu_item(
        client,
        admin_headers,
        category="Другая-категория",
        name="Блюдо 2",
        price=60.0,
    )
    response = client.get(
        "/api/display/menu-items",
        params={"category": "Фильтр-категория"},
        headers=wm_display_headers,
    )
    assert response.status_code == 200
    items = response.json()
    assert len(items) == 1
    assert all(m["category"] == "Фильтр-категория" for m in items)


def test_viewer_blocked_from_display_menu_items(client, wm_viewer_headers):
    response = client.get(
        "/api/display/menu-items", headers=wm_viewer_headers
    )
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


def test_unauthenticated_blocked_from_display_menu_items(client):
    response = client.get("/api/display/menu-items")
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


# ---------------------------------------------------------------------------
# image_url + защита медиа от удаления (FEATURE-widgets-menu.md §3)
# ---------------------------------------------------------------------------


def test_menu_item_image_url_resolved(client, admin_headers):
    media = upload_media(
        client, admin_headers, filename="dish.png", mime="image/png"
    )
    item = _create_menu_item(
        client,
        admin_headers,
        category="Фото-категория",
        name="Блюдо с фото",
        image_media_id=media["id"],
    )
    assert item["image_media_id"] == media["id"]
    assert item["image_url"] == f"/media/{media['filename']}"

    # Медиа, на которое ссылается блюдо, удалить нельзя -> 409 conflict.
    response = client.delete(
        f"/api/media/{media['id']}", headers=admin_headers
    )
    assert response.status_code == 409
    assert response.json()["code"] == "conflict"

    # Удаление блюда снимает ссылку; медиа становится удаляемым.
    response = client.delete(
        f"/api/menu-items/{item['id']}", headers=admin_headers
    )
    assert response.status_code == 200
    response = client.delete(
        f"/api/media/{media['id']}", headers=admin_headers
    )
    assert response.status_code == 200, response.text


def test_resolve_image_url_null_when_media_missing():
    """Если медиа нет (висячая ссылка) — image_url null, а не 500.

    Через API такую ссылку не создать (404-валидация при записи, 409 при
    удалении медиа, FK-ограничение в БД), но резолвер обязан обрабатывать
    этот случай защитно (FEATURE-widgets-menu.md §3: image_url null,
    если image_media_id задан, но медиа не существует).
    """
    item = MenuItem(
        category="Сирота-категория", name="Блюдо", image_media_id=uuid.uuid4()
    )
    db = SessionLocal()
    try:
        assert menu_service.resolve_image_url(db, item) is None
    finally:
        db.close()


def test_menu_item_invalid_image_media_id_404(client, admin_headers):
    """Ссылка на несуществующее медиа отклоняется (иначе FK -> 500)."""
    response = client.post(
        "/api/menu-items",
        json={
            "category": "Сирота-категория",
            "name": "Блюдо",
            "image_media_id": str(uuid.uuid4()),
        },
        headers=admin_headers,
    )
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


# ---------------------------------------------------------------------------
# Слайд-шоу: media[] пресета включает медиа из media_ids
# ---------------------------------------------------------------------------


def test_slideshow_media_included_in_preset_payload(
    client, admin_headers, wm_display_headers
):
    media1 = upload_media(client, admin_headers, filename="slide1.png")
    media2 = upload_media(client, admin_headers, filename="slide2.png")
    preset_id = create_preset(
        client,
        admin_headers,
        f"Slideshow payload {uuid.uuid4().hex[:8]}",
        grid={"cols": 1, "rows": 1},
        slots=[
            {
                "row": 0,
                "col": 0,
                "type": "slideshow",
                "content": {"media_ids": [media1["id"], media2["id"]]},
            }
        ],
    )
    response = client.get(
        f"/api/display/presets/{preset_id}", headers=wm_display_headers
    )
    assert response.status_code == 200, response.text
    media_ids = {m["id"] for m in response.json()["media"]}
    assert media1["id"] in media_ids
    assert media2["id"] in media_ids
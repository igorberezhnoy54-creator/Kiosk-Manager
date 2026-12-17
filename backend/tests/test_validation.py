"""Тесты валидации ввода: grid, типы, content слотов, длинные строки,
явные null в PATCH, нормализация пустого serial, LIKE-инъекции в search.

Фикстуры (client, admin_headers) — в tests/conftest.py;
хелперы — в tests/helpers.py.
"""
import pytest

from helpers import create_kiosk, create_preset


# ---------------------------------------------------------------------------
# Grid
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "grid",
    [
        {"cols": 0, "rows": 1},
        {"cols": -1, "rows": 1},
        {"cols": 11, "rows": 1},
        {"cols": 100000, "rows": 1},
        {"cols": 1, "rows": 0},
        {"cols": 1, "rows": -3},
        {"cols": 1, "rows": 999},
    ],
)
def test_invalid_grid_rejected(client, admin_headers, grid):
    response = client.post(
        "/api/presets",
        json={
            "name": f"Grid bad {grid}",
            "orientation": "landscape",
            "grid": grid,
        },
        headers=admin_headers,
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


def test_grid_boundaries_ok(client, admin_headers):
    """Гранично допустимый grid 10x10 и слоты (9, 9)."""
    preset_id = create_preset(
        client, admin_headers, "Grid 10x10", grid={"cols": 10, "rows": 10}
    )
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {
                    "row": 9,
                    "col": 9,
                    "type": "text",
                    "content": {"text": "corner"},
                    "order_idx": 0,
                }
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 200


# ---------------------------------------------------------------------------
# orientation / type / slot type
# ---------------------------------------------------------------------------


def test_invalid_orientation_and_kiosk_type(client, admin_headers):
    response = client.post(
        "/api/presets",
        json={
            "name": "Orientation bad",
            "orientation": "diagonal",
            "grid": {"cols": 1, "rows": 1},
        },
        headers=admin_headers,
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"

    response = client.post(
        "/api/kiosks",
        json={"name": "Type bad", "type": "ios"},
        headers=admin_headers,
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


def test_invalid_slot_type(client, admin_headers):
    preset_id = create_preset(client, admin_headers, "Slot type bad")
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {
                    "row": 0,
                    "col": 0,
                    "type": "audio",
                    "content": {"url": "x"},
                }
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


def test_slot_row_col_bounds(client, admin_headers):
    preset_id = create_preset(client, admin_headers, "Slot bounds")
    for row, col in [(10, 0), (0, 10), (-1, 0), (0, -1), (100, 100)]:
        response = client.patch(
            f"/api/presets/{preset_id}",
            json={
                "slots": [
                    {
                        "row": row,
                        "col": col,
                        "type": "text",
                        "content": {"text": "x"},
                    }
                ]
            },
            headers=admin_headers,
        )
        assert response.status_code == 422, (row, col)
        assert response.json()["code"] == "validation_error"


# ---------------------------------------------------------------------------
# content слотов по типу (SPEC/02-DATA-MODEL.md)
# ---------------------------------------------------------------------------


def test_slot_content_required_keys(client, admin_headers):
    """content должен содержать ключ, обязательный для типа слота."""
    preset_id = create_preset(client, admin_headers, "Content keys")
    bad_cases = [
        ("url", {}),
        ("url", {"media_id": "x"}),
        ("image", {}),
        ("image", {"url": "http://x"}),
        ("text", {"size": "xl"}),
        ("html", {}),
        ("video", {"loop": True}),
    ]
    for slot_type, content in bad_cases:
        response = client.patch(
            f"/api/presets/{preset_id}",
            json={
                "slots": [
                    {"row": 0, "col": 0, "type": slot_type, "content": content}
                ]
            },
            headers=admin_headers,
        )
        assert response.status_code == 422, (slot_type, content)
        assert response.json()["code"] == "validation_error"


def test_slot_content_value_types(client, admin_headers):
    """Обязательный ключ — строка; loop/mute у video — булевы."""
    preset_id = create_preset(client, admin_headers, "Content value types")
    cases = [
        {"row": 0, "col": 0, "type": "url", "content": {"url": 123}},
        {"row": 0, "col": 1, "type": "text", "content": {"text": None}},
        {
            "row": 1,
            "col": 0,
            "type": "video",
            "content": {"media_id": "x", "loop": "yes"},
        },
        {
            "row": 1,
            "col": 1,
            "type": "video",
            "content": {"media_id": "x", "mute": 1},
        },
    ]
    for slot in cases:
        response = client.patch(
            f"/api/presets/{preset_id}",
            json={"slots": [slot]},
            headers=admin_headers,
        )
        assert response.status_code == 422, slot
        assert response.json()["code"] == "validation_error"


def test_slot_content_empty_strings_allowed(client, admin_headers):
    """Пустые строки допустимы: admin UI сохраняет незаполненные слоты."""
    preset_id = create_preset(client, admin_headers, "Content empty ok")
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {"row": 0, "col": 0, "type": "url", "content": {"url": ""}},
                {
                    "row": 0,
                    "col": 1,
                    "type": "image",
                    "content": {"media_id": ""},
                },
                {
                    "row": 1,
                    "col": 0,
                    "type": "text",
                    "content": {"text": "", "size": "md", "align": "center"},
                },
                {"row": 1, "col": 1, "type": "html", "content": {"html": ""}},
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 200


# ---------------------------------------------------------------------------
# Длинные строки
# ---------------------------------------------------------------------------


def test_oversized_strings_rejected(client, admin_headers):
    long_129 = "A" * 129
    response = client.post(
        "/api/kiosks",
        json={"name": long_129, "type": "windows"},
        headers=admin_headers,
    )
    assert response.status_code == 422

    response = client.post(
        "/api/kiosks",
        json={"name": "ok", "type": "windows", "serial": long_129},
        headers=admin_headers,
    )
    assert response.status_code == 422

    response = client.post(
        "/api/presets",
        json={
            "name": long_129,
            "orientation": "landscape",
            "grid": {"cols": 1, "rows": 1},
        },
        headers=admin_headers,
    )
    assert response.status_code == 422

    response = client.post(
        "/api/auth/login", json={"username": "A" * 65, "password": "x"}
    )
    assert response.status_code == 422

    response = client.post(
        "/api/auth/login", json={"username": "school", "password": "A" * 256}
    )
    assert response.status_code == 422


# ---------------------------------------------------------------------------
# Явные null в PATCH (не-NULL поля) — 422, а не 500
# ---------------------------------------------------------------------------


def test_patch_kiosk_null_fields_422(client, admin_headers):
    kiosk = create_kiosk(
        client, admin_headers, "Null fields kiosk", serial="NULL-KIOSK-1"
    )
    for field in ("name", "type"):
        response = client.patch(
            f"/api/kiosks/{kiosk['id']}",
            json={field: None},
            headers=admin_headers,
        )
        assert response.status_code == 422, field
        assert response.json()["code"] == "validation_error"

    # Киоск не изменён.
    response = client.get(
        f"/api/kiosks/{kiosk['id']}", headers=admin_headers
    )
    assert response.json()["name"] == "Null fields kiosk"
    assert response.json()["type"] == "windows"

    # Nullable-поля по-прежнему можно очищать.
    response = client.patch(
        f"/api/kiosks/{kiosk['id']}",
        json={"serial": None},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json()["serial"] is None


def test_patch_preset_null_fields_422(client, admin_headers):
    preset_id = create_preset(client, admin_headers, "Null fields preset")
    for field in ("name", "orientation", "grid"):
        response = client.patch(
            f"/api/presets/{preset_id}",
            json={field: None},
            headers=admin_headers,
        )
        assert response.status_code == 422, field
        assert response.json()["code"] == "validation_error"

    # description — nullable, null очищает его.
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"description": None},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json()["description"] is None


# ---------------------------------------------------------------------------
# Пустой serial -> NULL (без UNIQUE-конфликта)
# ---------------------------------------------------------------------------


def test_empty_serial_normalized(client, admin_headers):
    """Несколько киосков с пустым serial — без 500 (UNIQUE пустых строк)."""
    k1 = create_kiosk(client, admin_headers, "Empty serial 1", serial="")
    k2 = create_kiosk(client, admin_headers, "Empty serial 2", serial="")
    k3 = create_kiosk(client, admin_headers, "Space serial", serial="   ")
    assert k1["serial"] is None
    assert k2["serial"] is None
    assert k3["serial"] is None

    # PATCH пустой строкой очищает serial.
    response = client.patch(
        f"/api/kiosks/{k1['id']}",
        json={"serial": "  "},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json()["serial"] is None


# ---------------------------------------------------------------------------
# LIKE-символы в search экранируются
# ---------------------------------------------------------------------------


def test_search_escapes_like_wildcards(client, admin_headers):
    create_kiosk(client, admin_headers, "Kiosk 50%_sale")
    create_kiosk(client, admin_headers, "Kiosk 50XYZsale")

    # Буквальный поиск '%'/'_' находит только киоск с literal-совпадением.
    response = client.get(
        "/api/kiosks",
        params={"search": "50%_sale"},
        headers=admin_headers,
    )
    assert response.status_code == 200
    names = {item["name"] for item in response.json()}
    assert "Kiosk 50%_sale" in names
    assert "Kiosk 50XYZsale" not in names

    # Обычный поиск продолжает работать.
    response = client.get(
        "/api/kiosks",
        params={"search": "50XYZ"},
        headers=admin_headers,
    )
    names = {item["name"] for item in response.json()}
    assert "Kiosk 50XYZsale" in names
    assert "Kiosk 50%_sale" not in names

"""QA-регрессии free-form редактора и смежных путей (раунд 2).

Найденные баги и их регрессионные тесты:

1. z_index/order_idx (slots) и position (menu_items) принимали любые
   Python-int (например, 10**30): валидация схемы пропускала значение,
   а INSERT падал с OverflowError/DataError -> необработанный 500
   вместо 422. Фикс: границы колонки Integer на уровне схем.
   Тесты: test_z_index_order_idx_out_of_range_422,
   test_int_bounds_accepted_and_roundtrip,
   test_menu_position_out_of_range_422.

2. Слот с геометрией (x/y) И устаревшими row/col treated роутером как
   grid: дедуп ошибочно отклонял два различных free-form элемента с
   одинаковыми (row,col) (422 "Duplicate slot"), а сохранённые
   non-null row/col отравляли UNIQUE(preset_id,row,col). Контракт
   (FEATURE-freeform-editor.md §1, §3): геометрия приоритетна, у
   free-form слотов row/col = NULL. Фикс: нормализация row/col -> NULL
   в SlotInput при заданной геометрии.
   Тесты: test_freeform_with_stale_grid_coords_not_deduped,
   test_mixed_grid_slot_and_freeform_shared_legacy_cell.

3. Удаление медиа не учитывало ссылки slideshow-слотов
   (content["media_ids"]), хотя payload клиентов/вьюера эти ссылки
   отдаёт (services/preset_service.py) — удаление оставляло висячий
   media_id и ломало рендер слайд-шоу. Фикс: _is_media_referenced
   сканирует и slideshow.
   Тест: test_slideshow_media_protected_from_delete.

Плюс регрессии-защита уже-working поведения: duplicate копирует
free-form-геометрию и режет длинные имена; client/preset несёт
геометрию (как display); отрицательный z_index допустим (CSS-слой).
"""
import uuid

from helpers import create_kiosk, create_preset, upload_media

# Граница колонки Integer (32 бита) — как INT_COLUMN_MIN/MAX в
# app/schemas/preset.py; литералы здесь независимы от кода.
_INT_MAX = 2**31 - 1
_INT_MIN = -(2**31)


def _ff(x, y, width=25.0, height=50.0, z_index=0, slot_type="text",
        content=None):
    return {
        "x": x,
        "y": y,
        "width": width,
        "height": height,
        "z_index": z_index,
        "type": slot_type,
        "content": content if content is not None else {"text": "ff"},
    }


# ---------------------------------------------------------------------------
# 1. Переполнение integer-колонок: было 500, стало 422
# ---------------------------------------------------------------------------


def test_z_index_order_idx_out_of_range_422(client, admin_headers):
    """z_index/order_idx вне диапазона колонки — 422, не 500."""
    preset_id = create_preset(
        client, admin_headers, f"QA int range {uuid.uuid4().hex[:6]}"
    )
    for field in ("z_index", "order_idx"):
        for value in (10**30, -(10**30), _INT_MAX + 1, _INT_MIN - 1):
            response = client.patch(
                f"/api/presets/{preset_id}",
                json={
                    "slots": [
                        {
                            "row": 0,
                            "col": 0,
                            "type": "text",
                            "content": {"text": "t"},
                            field: value,
                        }
                    ]
                },
                headers=admin_headers,
            )
            assert response.status_code == 422, (field, value, response.text)
            assert response.json()["code"] == "validation_error"


def test_int_bounds_accepted_and_roundtrip(client, admin_headers):
    """Границы ±2^31 и отрицательный z_index допустимы и сохраняются."""
    preset_id = create_preset(
        client, admin_headers, f"QA int bounds {uuid.uuid4().hex[:6]}"
    )
    cases = [
        {"z_index": _INT_MAX, "order_idx": 0},
        {"z_index": _INT_MIN, "order_idx": 0},
        {"z_index": -99, "order_idx": 7},  # CSS-слой снизу допустим
        {"z_index": 0, "order_idx": _INT_MAX},
    ]
    slots = []
    for i, case in enumerate(cases):
        slot = {"row": i, "col": 0, "type": "text",
                "content": {"text": "t"}}
        slot.update(case)
        slots.append(slot)
    response = client.patch(
        f"/api/presets/{preset_id}", json={"slots": slots},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    got = {(s["z_index"], s["order_idx"]) for s in detail["slots"]}
    expected = {(c["z_index"], c["order_idx"]) for c in cases}
    assert got == expected


def test_menu_position_out_of_range_422(client, admin_headers):
    """position блюда вне диапазона колонки — 422 (POST и PATCH)."""
    for huge in (10**30, -(10**30)):
        response = client.post(
            "/api/menu-items",
            json={"category": "QA", "name": "bludo", "position": huge},
            headers=admin_headers,
        )
        assert response.status_code == 422, (huge, response.text)
        assert response.json()["code"] == "validation_error"

    item = client.post(
        "/api/menu-items",
        json={"category": "QA", "name": "bludo", "position": 1},
        headers=admin_headers,
    ).json()
    response = client.patch(
        f"/api/menu-items/{item['id']}",
        json={"position": 10**30},
        headers=admin_headers,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "validation_error"


# ---------------------------------------------------------------------------
# 2. Free-form со старыми row/col: геометрия приоритетна, дедуп не мешает
# ---------------------------------------------------------------------------


def test_freeform_with_stale_grid_coords_not_deduped(client, admin_headers):
    """Два free-form элемента с одинаковыми устаревшими (row,col) — 200.

    До фикса роутер дедуплицировал их как grid-слоты (422 Duplicate),
    хотя рендер использует геометрию (row/col игнорируются). После
    нормализации row/col = NULL хранились оба элемента.
    """
    preset_id = create_preset(
        client, admin_headers, f"QA stale coords {uuid.uuid4().hex[:6]}"
    )
    slots = [
        {"row": 0, "col": 0, "x": 10.0, "y": 20.0, "width": 30.0,
         "height": 40.0, "type": "text", "content": {"text": "a"}},
        {"row": 0, "col": 0, "x": 60.0, "y": 70.0, "width": 30.0,
         "height": 40.0, "type": "text", "content": {"text": "b"}},
    ]
    response = client.patch(
        f"/api/presets/{preset_id}", json={"slots": slots},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text

    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    assert len(detail["slots"]) == 2
    # Free-form выигрывает у grid-координат: row/col записаны как NULL.
    assert all(
        s["row"] is None and s["col"] is None for s in detail["slots"]
    )
    positions = {(s["x"], s["y"]) for s in detail["slots"]}
    assert positions == {(10.0, 20.0), (60.0, 70.0)}


def test_mixed_grid_slot_and_freeform_shared_legacy_cell(
    client, admin_headers
):
    """Grid-слот (0,0) + free-form со старым (0,0) в одном пресете — 200."""
    preset_id = create_preset(
        client, admin_headers, f"QA mixed cell {uuid.uuid4().hex[:6]}"
    )
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {"row": 0, "col": 0, "type": "text",
                 "content": {"text": "grid"}},
                {"row": 0, "col": 0, "x": 25.0, "y": 25.0, "width": 10.0,
                 "height": 10.0, "type": "clock", "content": {}},
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    assert len(detail["slots"]) == 2
    grid = next(s for s in detail["slots"] if s["row"] is not None)
    freeform = next(s for s in detail["slots"] if s["x"] is not None)
    assert (grid["row"], grid["col"]) == (0, 0)
    assert freeform["row"] is None and freeform["col"] is None


# ---------------------------------------------------------------------------
# 3. Медиа, на которое ссылается slideshow, защищено от удаления
# ---------------------------------------------------------------------------


def test_slideshow_media_protected_from_delete(client, admin_headers):
    """Slideshow ссылается на медиа через content.media_ids — 409.

    Payload клиентов/вьюера включает media этого slideshow
    (preset_service), поэтому удаление должно отклоняться, иначе на
    клиентах остаётся висячий media_id и сломанный слайд-шоу рендер.
    """
    media = upload_media(
        client, admin_headers, filename="slide.png", mime="image/png"
    )
    preset_id = create_preset(
        client, admin_headers, f"QA slideshow ref {uuid.uuid4().hex[:6]}"
    )
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {
                    "row": 0,
                    "col": 0,
                    "type": "slideshow",
                    "content": {"media_ids": [media["id"]],
                                "interval_sec": 5},
                }
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text

    response = client.delete(
        f"/api/media/{media['id']}", headers=admin_headers
    )
    assert response.status_code == 409, response.text
    assert response.json()["code"] == "conflict"

    # Ссылка убрана — медиа становится удаляемым.
    response = client.patch(
        f"/api/presets/{preset_id}", json={"slots": []},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    response = client.delete(
        f"/api/media/{media['id']}", headers=admin_headers
    )
    assert response.status_code == 200, response.text


# ---------------------------------------------------------------------------
# 4. Регрессии working-поведения: duplicate и client/preset
# ---------------------------------------------------------------------------


def test_duplicate_copies_freeform_geometry_and_trims_name(
    client, admin_headers
):
    """duplicate копирует x/y/w/h/z_index и режет имя до лимита 128."""
    long_name = "L" * 128
    preset_id = create_preset(
        client, admin_headers, long_name,
        slots=[
            _ff(10.0, 20.0, width=30.0, height=40.0, z_index=3),
            {"row": 0, "col": 0, "type": "text",
             "content": {"text": "grid"}},
        ],
    )
    response = client.post(
        f"/api/presets/{preset_id}/duplicate", headers=admin_headers
    )
    assert response.status_code == 200, response.text
    copy = response.json()
    # Имя копии не длиннее String(128) и помечено "(copy)".
    assert len(copy["name"]) <= 128
    assert copy["name"].endswith("(copy)")

    source_slots = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()["slots"]
    for slot in copy["slots"]:
        original = next(
            s
            for s in source_slots
            if s["type"] == slot["type"]
            and s["x"] == slot["x"]
            and s["y"] == slot["y"]
        )
        assert slot["width"] == original["width"]
        assert slot["height"] == original["height"]
        assert slot["z_index"] == original["z_index"]
        assert slot["content"] == original["content"]


def test_client_preset_carries_freeform_geometry(client, admin_headers):
    """GET /api/client/preset: free-form слоты несут x/y/w/h/z_index,
    legacy grid-слот — null-геометрию (парная проверка к display)."""
    preset_id = create_preset(
        client,
        admin_headers,
        f"QA client geom {uuid.uuid4().hex[:6]}",
        slots=[
            {"row": 0, "col": 0, "type": "text",
             "content": {"text": "legacy"}},
            _ff(5.0, 15.0, width=20.0, height=30.0, z_index=4),
        ],
    )
    kiosk = create_kiosk(
        client,
        admin_headers,
        f"QA kiosk {uuid.uuid4().hex[:6]}",
        preset_id=preset_id,
    )
    activated = client.post(
        "/api/client/activate", json={"kiosk_id": kiosk["id"]}
    )
    assert activated.status_code == 200, activated.text
    token = activated.json()["api_token"]

    response = client.get(
        "/api/client/preset", headers={"X-Kiosk-Token": token}
    )
    assert response.status_code == 200, response.text
    slots = response.json()["slots"]
    assert len(slots) == 2
    freeform = next(s for s in slots if s["x"] is not None)
    assert freeform["y"] == 15.0
    assert freeform["width"] == 20.0
    assert freeform["height"] == 30.0
    assert freeform["z_index"] == 4
    legacy = next(s for s in slots if s["x"] is None)
    assert legacy["row"] == 0 and legacy["col"] == 0
    assert legacy["z_index"] == 0
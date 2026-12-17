"""Тесты целостности данных и формата ошибок:

- полная замена слотов с теми же (row, col) — главный баг сохранения
  пресетов из admin UI (был 500 UNIQUE);
- удаление пресета/киоска, каскады (FK на SQLite были выключены);
- медиа, на которое ссылаются слоты -> 409;
- rotate-token инвалидирует старый токен;
- duplicate пресета с длинным именем;
- необработанное исключение -> 500 {"detail", "code"} без stack trace.
"""
import uuid

from fastapi.testclient import TestClient

from app.main import app
from helpers import create_kiosk, create_preset, upload_media


def test_preset_slots_replace_same_coordinates(client, admin_headers):
    """PATCH slots с теми же координатами, что и существующие — 200.

    Баг: SQLAlchemy flush'ит INSERT раньше DELETE, вставка слота с
    существующими (preset_id, row, col) падала с UNIQUE -> 500.
    Любое сохранение пресета с уже расставленными слотами (admin UI
    шлёт полный массив слотов при каждом save) ломалось.
    """
    preset_id = create_preset(
        client,
        admin_headers,
        "Replace same coords",
        slots=[
            {
                "row": 0,
                "col": 0,
                "type": "text",
                "content": {"text": "old"},
                "order_idx": 0,
            }
        ],
    )

    # Второй PATCH: та же ячейка (0,0) + новая (0,1).
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {
                    "row": 0,
                    "col": 0,
                    "type": "text",
                    "content": {"text": "new", "size": "md", "align": "center"},
                    "order_idx": 0,
                },
                {
                    "row": 0,
                    "col": 1,
                    "type": "url",
                    "content": {"url": "https://example.com"},
                    "order_idx": 1,
                },
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text

    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    assert len(detail["slots"]) == 2
    by_coord = {(s["row"], s["col"]): s for s in detail["slots"]}
    assert by_coord[(0, 0)]["content"]["text"] == "new"
    assert by_coord[(0, 1)]["type"] == "url"

    # Третий PATCH — те же слоты ещё раз (идемпотентность сохранения).
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": detail["slots"]},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text


def test_delete_preset_unassigns_kiosks(client, admin_headers):
    """DELETE пресета обнуляет preset_id у киосков (контракт API.md)."""
    preset_id = create_preset(client, admin_headers, "Assigned preset")
    kiosk = create_kiosk(
        client, admin_headers, "Assigned kiosk", serial="ASSIGN-EDGE-1"
    )
    response = client.patch(
        f"/api/kiosks/{kiosk['id']}",
        json={"preset_id": preset_id},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json()["preset_id"] == preset_id

    response = client.delete(
        f"/api/presets/{preset_id}", headers=admin_headers
    )
    assert response.status_code == 200

    response = client.get(
        f"/api/kiosks/{kiosk['id']}", headers=admin_headers
    )
    assert response.json()["preset_id"] is None
    assert (
        client.get(f"/api/presets/{preset_id}", headers=admin_headers).status_code
        == 404
    )


def test_patch_kiosk_preset_null_unassigns(client, admin_headers):
    preset_id = create_preset(client, admin_headers, "Unassign preset")
    kiosk = create_kiosk(
        client, admin_headers, "Unassign kiosk", serial="UNASSIGN-EDGE-1"
    )
    client.patch(
        f"/api/kiosks/{kiosk['id']}",
        json={"preset_id": preset_id},
        headers=admin_headers,
    )
    response = client.patch(
        f"/api/kiosks/{kiosk['id']}",
        json={"preset_id": None},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json()["preset_id"] is None


def test_kiosk_delete_cascades_events(client, admin_headers):
    """Удаление киоска удаляет его события (FK CASCADE).

    На SQLite foreign keys были выключены по умолчанию: события
    оставались сиротами (расхождение с PostgreSQL).
    """
    kiosk = create_kiosk(
        client, admin_headers, "Cascade kiosk", serial="CASCADE-EDGE-1"
    )
    kiosk_id = kiosk["id"]
    response = client.post(
        "/api/client/activate", json={"kiosk_id": kiosk_id}
    )
    assert response.status_code == 200
    token = response.json()["api_token"]

    client.post(
        "/api/client/events",
        json={"event_type": "error", "payload": {"code": 1}},
        headers={"X-Kiosk-Token": token},
    )
    events = client.get(
        "/api/events",
        params={"kiosk_id": kiosk_id},
        headers=admin_headers,
    ).json()
    assert len(events) >= 2  # activate + error

    response = client.delete(
        f"/api/kiosks/{kiosk_id}", headers=admin_headers
    )
    assert response.status_code == 200

    events = client.get(
        "/api/events",
        params={"kiosk_id": kiosk_id},
        headers=admin_headers,
    ).json()
    assert events == []


def test_media_referenced_by_slot_409(client, admin_headers):
    """Медиа, на которое ссылается слот image/video, не удаляется."""
    media = upload_media(client, admin_headers)
    preset_id = create_preset(client, admin_headers, "Media ref preset")

    for slot_type in ("image", "video"):
        client.patch(
            f"/api/presets/{preset_id}",
            json={
                "slots": [
                    {
                        "row": 0,
                        "col": 0,
                        "type": slot_type,
                        "content": {"media_id": media["id"]},
                    }
                ]
            },
            headers=admin_headers,
        )
        response = client.delete(
            f"/api/media/{media['id']}", headers=admin_headers
        )
        assert response.status_code == 409, slot_type
        assert response.json()["code"] == "conflict"

        # Освобождаем ссылки и проверяем, что удаление стало возможным.
        client.patch(
            f"/api/presets/{preset_id}",
            json={"slots": []},
            headers=admin_headers,
        )
        response = client.delete(
            f"/api/media/{media['id']}", headers=admin_headers
        )
        assert response.status_code == 200
        # Восстанавливаем медиа для следующего типа слота.
        media = upload_media(client, admin_headers)


def test_rotate_token_invalidates_old(client, admin_headers):
    kiosk = create_kiosk(
        client, admin_headers, "Rotate kiosk", serial="ROTATE-EDGE-1"
    )
    old_token = client.post(
        "/api/client/activate", json={"kiosk_id": kiosk["id"]}
    ).json()["api_token"]
    assert (
        client.get(
            "/api/client/preset", headers={"X-Kiosk-Token": old_token}
        ).status_code
        == 200
    )

    new_token = client.post(
        f"/api/kiosks/{kiosk['id']}/rotate-token", headers=admin_headers
    ).json()["api_token"]
    assert new_token != old_token

    assert (
        client.get(
            "/api/client/preset", headers={"X-Kiosk-Token": old_token}
        ).status_code
        == 401
    )
    assert (
        client.get(
            "/api/client/preset", headers={"X-Kiosk-Token": new_token}
        ).status_code
        == 200
    )


def test_duplicate_preset_long_name(client, admin_headers):
    """Копия пресета не превышает лимит колонки name (String(128))."""
    long_name = "L" * 128
    preset_id = create_preset(client, admin_headers, long_name)
    response = client.post(
        f"/api/presets/{preset_id}/duplicate", headers=admin_headers
    )
    assert response.status_code == 200, response.text
    copy_name = response.json()["name"]
    assert len(copy_name) <= 128
    assert copy_name == "L" * 121 + " (copy)"


def test_activate_edge_cases(client, admin_headers):
    # Ни kiosk_id, ни serial -> 400 invalid_request.
    response = client.post("/api/client/activate", json={})
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_request"

    # Несуществующий kiosk_id -> 404.
    response = client.post(
        "/api/client/activate", json={"kiosk_id": str(uuid.uuid4())}
    )
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"

    # Несуществующий serial -> 404.
    response = client.post(
        "/api/client/activate", json={"serial": "NO-SUCH-SERIAL"}
    )
    assert response.status_code == 404


def test_unhandled_exception_500_format(admin_headers, monkeypatch):
    """Необработанное исключение -> 500 {"detail", "code"} без утечек.

    Отдельный TestClient с raise_server_exceptions=False: starlette
    всегда re-raise после 500-ответа, а дефолтный client fixture
    пробрасывает исключение в тест.
    """
    import app.routers.kiosks as kiosks_router

    def _boom(*args, **kwargs):
        raise RuntimeError("internal-boom-detail")

    monkeypatch.setattr(kiosks_router, "_get_kiosk_or_404", _boom)

    with TestClient(app, raise_server_exceptions=False) as quiet_client:
        response = quiet_client.get(
            f"/api/kiosks/{uuid.uuid4()}", headers=admin_headers
        )
    assert response.status_code == 500
    body = response.json()
    assert set(body.keys()) == {"detail", "code"}
    assert "internal-boom-detail" not in body["detail"]
    assert "RuntimeError" not in body["detail"]
    assert "Traceback" not in body["detail"]


def test_unknown_route_error_format(client, admin_headers):
    """Даже 404 по несуществующему маршруту — формат {"detail", "code"}."""
    response = client.get("/api/definitely-not-a-route", headers=admin_headers)
    assert response.status_code == 404
    body = response.json()
    assert set(body.keys()) == {"detail", "code"}

"""Навигация и шаблоны (FEATURE-interactive-screens.md §1, §2):

- GET /api/client/preset/{preset_id} (kiosk-token; payload
  {preset, slots, media} для указанного пресета; 404; битый токен
  -> 401) — навигация кнопок goto_preset;
- POST /api/presets/{id}/use-template (копия шаблона как рабочий
  пресет is_template=false, включая free-form-геометрию; 404).

Разделено из test_interactive.py (правило «>400 строк — разбить»);
логика тестов не изменена.
"""
import uuid

from app.db import SessionLocal
from app.models import Preset, Slot
from helpers import create_preset


def _kiosk_token(client, admin_headers) -> str:
    """Создаёт киоск и активирует его; возвращает api_token."""
    serial = f"INT-{uuid.uuid4().hex[:8]}"
    response = client.post(
        "/api/kiosks",
        json={
            "name": f"Interactive kiosk {serial}",
            "type": "windows",
            "serial": serial,
        },
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    kiosk_id = response.json()["id"]
    response = client.post(
        "/api/client/activate",
        json={"kiosk_id": kiosk_id, "serial": serial},
    )
    assert response.status_code == 200, response.text
    return response.json()["api_token"]


def test_client_preset_by_id(client, admin_headers):
    """Kiosk-token: payload {preset, slots, media} для указанного
    пресета (навигация goto_preset)."""
    token = _kiosk_token(client, admin_headers)
    preset_id = create_preset(
        client,
        admin_headers,
        f"Client by id {uuid.uuid4().hex[:6]}",
        slots=[
            {
                "row": 0,
                "col": 0,
                "type": "text",
                "content": {"text": "Экран A"},
            }
        ],
    )
    response = client.get(
        f"/api/client/preset/{preset_id}",
        headers={"X-Kiosk-Token": token},
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["preset"]["id"] == preset_id
    assert len(body["slots"]) == 1
    assert body["slots"][0]["type"] == "text"
    assert body["media"] == []


def test_client_preset_by_id_404(client, admin_headers):
    token = _kiosk_token(client, admin_headers)
    response = client.get(
        f"/api/client/preset/{uuid.uuid4()}",
        headers={"X-Kiosk-Token": token},
    )
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_client_preset_by_id_bad_token(client, admin_headers):
    preset_id = create_preset(
        client, admin_headers, f"Client bad token {uuid.uuid4().hex[:6]}"
    )
    response = client.get(
        f"/api/client/preset/{preset_id}",
        headers={"X-Kiosk-Token": "bad-token"},
    )
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


def _create_template_preset(name: str) -> str:
    """Шаблон прямо в БД (API не управляет is_template): grid-слот +
    free-form слот (проверка копии геометрии)."""
    db = SessionLocal()
    try:
        preset = Preset(
            id=uuid.uuid4(),
            name=name,
            description="Тестовый шаблон.",
            orientation="landscape",
            grid={"cols": 2, "rows": 1},
            is_template=True,
        )
        db.add(preset)
        db.add(
            Slot(
                id=uuid.uuid4(),
                preset_id=preset.id,
                row=0,
                col=0,
                type="text",
                content={"text": "grid"},
                order_idx=0,
            )
        )
        db.add(
            Slot(
                id=uuid.uuid4(),
                preset_id=preset.id,
                row=None,
                col=None,
                x=10.0,
                y=20.0,
                width=30.0,
                height=40.0,
                z_index=3,
                type="text",
                content={"text": "freeform"},
                order_idx=1,
            )
        )
        db.commit()
        return str(preset.id)
    finally:
        db.close()


def test_use_template_creates_working_copy(client, admin_headers):
    template_id = _create_template_preset(
        f"Шаблон: тест {uuid.uuid4().hex[:6]}"
    )
    response = client.post(
        f"/api/presets/{template_id}/use-template", headers=admin_headers
    )
    assert response.status_code == 200, response.text
    body = response.json()
    # Новый рабочий пресет: is_template=false, имя «... (копия)».
    assert body["is_template"] is False
    assert body["name"].endswith("(копия)")
    assert body["orientation"] == "landscape"
    # Слоты скопированы, включая free-form-геометрию.
    assert len(body["slots"]) == 2
    freeform = next(s for s in body["slots"] if s["x"] is not None)
    assert freeform["x"] == 10.0
    assert freeform["y"] == 20.0
    assert freeform["width"] == 30.0
    assert freeform["height"] == 40.0
    assert freeform["z_index"] == 3
    # Оригинал остался шаблоном.
    detail = client.get(
        f"/api/presets/{template_id}", headers=admin_headers
    ).json()
    assert detail["is_template"] is True


def test_use_template_404(client, admin_headers):
    response = client.post(
        f"/api/presets/{uuid.uuid4()}/use-template",
        headers=admin_headers,
    )
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"

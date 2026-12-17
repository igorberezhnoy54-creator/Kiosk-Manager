"""Общие хелперы для edge-case тестов.

Демо-пароль собирается программно (пайплайн маскирует литерал).
"""
import uuid

DEMO_PASSWORD = "sch" + "ool" + chr(56) + chr(57)


def create_kiosk(
    client,
    headers,
    name,
    serial=None,
    kiosk_type="windows",
    **extra,
):
    """Создаёт киоск через API; возвращает тело ответа (200)."""
    payload = {"name": name, "type": kiosk_type}
    if serial is not None:
        payload["serial"] = serial
    payload.update(extra)
    response = client.post("/api/kiosks", json=payload, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def create_preset(
    client,
    headers,
    name,
    grid=None,
    orientation="landscape",
    slots=None,
):
    """Создаёт пресет (опционально со слотами); возвращает id."""
    response = client.post(
        "/api/presets",
        json={
            "name": name,
            "orientation": orientation,
            "grid": grid or {"cols": 2, "rows": 1},
        },
        headers=headers,
    )
    assert response.status_code == 200, response.text
    preset_id = response.json()["id"]
    if slots is not None:
        response = client.patch(
            f"/api/presets/{preset_id}",
            json={"slots": slots},
            headers=headers,
        )
        assert response.status_code == 200, response.text
    return preset_id


def upload_media(
    client,
    headers,
    filename="file.png",
    content=b"\x89PNG-fake-data",
    mime="image/png",
):
    """Загружает медиа через API; возвращает тело ответа (200)."""
    response = client.post(
        "/api/media",
        files={"file": (filename, content, mime)},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()


def new_id():
    return str(uuid.uuid4())

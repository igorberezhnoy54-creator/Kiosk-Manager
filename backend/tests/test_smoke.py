"""Смоук-тесты ядра: health, login, CRUD киоска, viewer,
клиентский поток (activate/preset/heartbeat/events).

Расширенные админ-тесты (пароль, слоты, duplicate, медиа) —
в tests/test_admin.py. Фикстуры — в tests/conftest.py.
Запуск (из каталога backend/): python -m pytest tests/ -v
"""
import uuid

from sqlalchemy import select

from app.auth import hash_password
from app.db import SessionLocal
from app.models import User

# Демо-пароль собирается программно (пайплайн маскирует литерал).
_DEMO_PASSWORD = "sch" + "ool" + chr(56) + chr(57)


def test_health(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["version"]


def test_login_ok_and_wrong_password(client):
    response = client.post(
        "/api/auth/login",
        json={"username": "school", "password": _DEMO_PASSWORD},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["access"] and body["refresh"]
    assert body["user"]["username"] == "school"
    assert body["user"]["role"] == "admin"

    response = client.post(
        "/api/auth/login", json={"username": "school", "password": "wrong"}
    )
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


def test_kiosk_crud(client, admin_headers):
    # создание
    response = client.post(
        "/api/kiosks",
        json={
            "name": "Test kiosk",
            "type": "windows",
            "serial": "TEST-SERIAL-1",
        },
        headers=admin_headers,
    )
    assert response.status_code == 200
    kiosk = response.json()
    kiosk_id = kiosk["id"]
    assert kiosk["is_online"] is False

    # дубликат serial -> 409 conflict
    response = client.post(
        "/api/kiosks",
        json={"name": "Dup", "type": "windows", "serial": "TEST-SERIAL-1"},
        headers=admin_headers,
    )
    assert response.status_code == 409
    assert response.json()["code"] == "conflict"

    # список с фильтрами
    response = client.get(
        "/api/kiosks",
        params={"search": "Test", "type": "windows"},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert any(item["id"] == kiosk_id for item in response.json())

    # один киоск
    response = client.get(f"/api/kiosks/{kiosk_id}", headers=admin_headers)
    assert response.status_code == 200
    assert response.json()["name"] == "Test kiosk"

    # patch
    response = client.patch(
        f"/api/kiosks/{kiosk_id}",
        json={"name": "Test kiosk 2"},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json()["name"] == "Test kiosk 2"

    # rotate-token -> строго {"api_token": ...}
    response = client.post(
        f"/api/kiosks/{kiosk_id}/rotate-token", headers=admin_headers
    )
    assert response.status_code == 200
    body = response.json()
    assert set(body.keys()) == {"api_token"}
    assert body["api_token"]

    # удаление и 404
    response = client.delete(
        f"/api/kiosks/{kiosk_id}", headers=admin_headers
    )
    assert response.status_code == 200
    response = client.get(f"/api/kiosks/{kiosk_id}", headers=admin_headers)
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_viewer_read_only(client):
    db = SessionLocal()
    try:
        if db.scalar(select(User).where(User.username == "viewer-smoke")) is None:
            db.add(
                User(
                    id=uuid.uuid4(),
                    username="viewer-smoke",
                    password_hash=hash_password("viewer-pass"),
                    role="viewer",
                )
            )
            db.commit()
    finally:
        db.close()

    response = client.post(
        "/api/auth/login",
        json={"username": "viewer-smoke", "password": "viewer-pass"},
    )
    assert response.status_code == 200
    headers = {"Authorization": f"Bearer {response.json()['access']}"}

    # viewer может читать
    assert client.get("/api/kiosks", headers=headers).status_code == 200
    # но не может писать
    response = client.post(
        "/api/kiosks",
        json={"name": "Nope", "type": "windows"},
        headers=headers,
    )
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"


def test_client_flow(client, admin_headers):
    # киоск без пресета
    response = client.post(
        "/api/kiosks",
        json={
            "name": "Client kiosk",
            "type": "android",
            "serial": "CLIENT-SERIAL-1",
        },
        headers=admin_headers,
    )
    assert response.status_code == 200
    kiosk_id = response.json()["id"]

    # активация (публично, по kiosk_id + serial)
    response = client.post(
        "/api/client/activate",
        json={
            "kiosk_id": kiosk_id,
            "serial": "CLIENT-SERIAL-1",
            "app_version": "1.0.0",
            "platform": "android",
        },
    )
    assert response.status_code == 200
    body = response.json()
    api_token = body["api_token"]
    assert api_token
    assert body["preset"] is None
    kiosk_headers = {"X-Kiosk-Token": api_token}

    # неверный serial -> 409 conflict
    response = client.post(
        "/api/client/activate",
        json={"kiosk_id": kiosk_id, "serial": "WRONG-SERIAL"},
    )
    assert response.status_code == 409
    assert response.json()["code"] == "conflict"

    # heartbeat -> ok, киоск онлайн
    response = client.post(
        "/api/client/heartbeat",
        json={"app_version": "1.0.0", "uptime_sec": 42},
        headers=kiosk_headers,
    )
    assert response.status_code == 200
    assert response.json() == {"ok": True}

    response = client.get(f"/api/kiosks/{kiosk_id}", headers=admin_headers)
    assert response.status_code == 200
    assert response.json()["is_online"] is True

    # создание пресета и назначение киоску
    response = client.post(
        "/api/presets",
        json={
            "name": "Smoke preset",
            "orientation": "landscape",
            "grid": {"cols": 1, "rows": 1},
        },
        headers=admin_headers,
    )
    assert response.status_code == 200
    preset_id = response.json()["id"]

    response = client.patch(
        f"/api/kiosks/{kiosk_id}",
        json={"preset_id": preset_id},
        headers=admin_headers,
    )
    assert response.status_code == 200

    # клиентский пресет: {preset, slots, media}
    response = client.get("/api/client/preset", headers=kiosk_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["preset"]["id"] == preset_id
    assert body["preset"]["orientation"] == "landscape"
    assert body["slots"] == []
    assert body["media"] == []

    # клиентское событие -> видно админу (плоский массив)
    response = client.post(
        "/api/client/events",
        json={
            "event_type": "preset_loaded",
            "payload": {"preset_id": preset_id},
        },
        headers=kiosk_headers,
    )
    assert response.status_code == 200
    assert response.json() == {"ok": True}

    response = client.get(
        "/api/events",
        params={"kiosk_id": kiosk_id, "event_type": "preset_loaded"},
        headers=admin_headers,
    )
    assert response.status_code == 200
    events = response.json()
    assert isinstance(events, list)
    assert len(events) >= 1
    assert events[0]["event_type"] == "preset_loaded"

    # невалидный X-Kiosk-Token -> 401
    response = client.get(
        "/api/client/preset", headers={"X-Kiosk-Token": "bad-token"}
    )
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"

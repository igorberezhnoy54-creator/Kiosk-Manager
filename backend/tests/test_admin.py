"""Расширенные админ-тесты: смена пароля, слоты пресета (полная замена),
duplicate пресета, загрузка/список/удаление медиа.

Фикстуры (client, admin_headers, БД) — в tests/conftest.py.
Запуск (из каталога backend/): python -m pytest tests/ -v
"""
import uuid

from sqlalchemy import select

from app.auth import hash_password
from app.db import SessionLocal
from app.models import User


def _create_user(username: str, password: str, role: str = "admin") -> None:
    db = SessionLocal()
    try:
        if db.scalar(select(User).where(User.username == username)) is None:
            db.add(
                User(
                    id=uuid.uuid4(),
                    username=username,
                    password_hash=hash_password(password),
                    role=role,
                )
            )
            db.commit()
    finally:
        db.close()


def test_change_password_and_login_with_new(client):
    _create_user("pw-user", "old-pass-1")

    response = client.post(
        "/api/auth/login",
        json={"username": "pw-user", "password": "old-pass-1"},
    )
    assert response.status_code == 200
    headers = {"Authorization": f"Bearer {response.json()['access']}"}

    # неверный current_password -> 401 invalid_credentials
    response = client.post(
        "/api/auth/password",
        json={"current_password": "wrong", "new_password": "new-pass-2"},
        headers=headers,
    )
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"

    # успешная смена -> {"ok": true}
    response = client.post(
        "/api/auth/password",
        json={"current_password": "old-pass-1", "new_password": "new-pass-2"},
        headers=headers,
    )
    assert response.status_code == 200
    assert response.json() == {"ok": True}

    # вход с новым паролем
    response = client.post(
        "/api/auth/login",
        json={"username": "pw-user", "password": "new-pass-2"},
    )
    assert response.status_code == 200


def test_preset_slots_replacement(client, admin_headers):
    """PATCH /api/presets/{id} со slots — полная замена коллекции."""
    response = client.post(
        "/api/presets",
        json={
            "name": "Slots preset",
            "orientation": "landscape",
            "grid": {"cols": 2, "rows": 1},
        },
        headers=admin_headers,
    )
    assert response.status_code == 200
    preset_id = response.json()["id"]

    # начальное состояние — слоты пустые
    response = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    )
    assert response.json()["slots"] == []

    # запись слотов
    slots = [
        {
            "row": 0,
            "col": 0,
            "type": "url",
            "content": {"url": "https://example.com"},
            "order_idx": 0,
        },
        {
            "row": 0,
            "col": 1,
            "type": "text",
            "content": {"text": "Привет", "size": "xl", "align": "center"},
            "order_idx": 1,
        },
    ]
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": slots},
        headers=admin_headers,
    )
    assert response.status_code == 200

    response = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    )
    body = response.json()
    assert len(body["slots"]) == 2

    # дубликат (row, col) -> 422
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {"row": 0, "col": 0, "type": "text", "content": {}},
                {"row": 0, "col": 0, "type": "text", "content": {}},
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"

    # полная замена пустым массивом
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": []},
        headers=admin_headers,
    )
    assert response.status_code == 200
    response = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    )
    assert response.json()["slots"] == []

    # PATCH без slots — слоты не трогаются, другие поля меняются
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"name": "Slots preset renamed"},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json()["name"] == "Slots preset renamed"
    response = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    )
    assert response.json()["slots"] == []


def test_preset_duplicate(client, admin_headers):
    response = client.post(
        "/api/presets",
        json={
            "name": "Dup source",
            "orientation": "portrait",
            "grid": {"cols": 1, "rows": 2},
        },
        headers=admin_headers,
    )
    assert response.status_code == 200
    preset_id = response.json()["id"]

    client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {
                    "row": 0,
                    "col": 0,
                    "type": "text",
                    "content": {"text": "A"},
                    "order_idx": 0,
                }
            ]
        },
        headers=admin_headers,
    )

    response = client.post(
        f"/api/presets/{preset_id}/duplicate", headers=admin_headers
    )
    assert response.status_code == 200
    copy = response.json()
    assert copy["id"] != preset_id
    assert copy["name"] == "Dup source (copy)"
    assert len(copy["slots"]) == 1
    assert copy["slots"][0]["type"] == "text"


def test_media_upload_list_delete(client, admin_headers):
    """Загрузка медиа: MIME-check, url в ответе и в списке, удаление."""
    response = client.post(
        "/api/media",
        files={"file": ("poster.png", b"\x89PNG-fake-data", "image/png")},
        headers=admin_headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["url"].startswith("/media/")
    assert body["mime_type"] == "image/png"
    assert body["original_name"] == "poster.png"

    # поддерживается в списке с url
    response = client.get("/api/media", headers=admin_headers)
    assert response.status_code == 200
    assert any(
        item["id"] == body["id"] and item["url"] == body["url"]
        for item in response.json()
    )

    # не-медиа MIME -> 415 unsupported_media_type
    response = client.post(
        "/api/media",
        files={"file": ("doc.txt", b"plain text", "text/plain")},
        headers=admin_headers,
    )
    assert response.status_code == 415
    assert response.json()["code"] == "unsupported_media_type"

    # удаление
    response = client.delete(
        f"/api/media/{body['id']}", headers=admin_headers
    )
    assert response.status_code == 200
    response = client.get("/api/media", headers=admin_headers)
    assert all(item["id"] != body["id"] for item in response.json())

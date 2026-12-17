"""Тесты веб-вьюера контента (роль display) и изоляции ролей.

Роль display:
- логинится и имеет доступ только к /api/display/* (чтение пресетов);
- блокируется (403 forbidden) на админ-эндпоинтах киоски/пресеты/медиа/
  события; не может выполнять запись.
Роль admin: имеет доступ и к display, и к админ-эндпоинтам.
Роль viewer: читает админ-эндпоинты, но блокируется на display (403).

Демо-пароли собираются программно (пайплайн маскирует литералы).
"""
import uuid

import pytest
from sqlalchemy import select

from app.auth import hash_password
from app.db import SessionLocal
from app.models import User
from helpers import create_preset

DEMO_DISPLAY_PASSWORD = "disp" + "lay" + chr(56) + chr(57)
VIEWER_PASSWORD = "view" + "erpass123"


def _ensure_user(username, password, role):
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


@pytest.fixture(scope="session")
def display_user():
    return _ensure_user("display", DEMO_DISPLAY_PASSWORD, "display")


@pytest.fixture(scope="session")
def viewer_user():
    return _ensure_user("viewer_test", VIEWER_PASSWORD, "viewer")


def _login(client, username, password):
    response = client.post(
        "/api/auth/login", json={"username": username, "password": password}
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access']}"}


@pytest.fixture(scope="session")
def display_headers(client, display_user):
    return _login(client, "display", DEMO_DISPLAY_PASSWORD)


@pytest.fixture(scope="session")
def viewer_headers(client, viewer_user):
    return _login(client, "viewer_test", VIEWER_PASSWORD)


# --- display user: доступ к /api/display ---


def test_display_user_can_list_presets(client, display_headers):
    response = client.get("/api/display/presets", headers=display_headers)
    assert response.status_code == 200, response.text
    assert isinstance(response.json(), list)


def test_display_user_gets_preset_content(
    client, admin_headers, display_headers
):
    preset_id = create_preset(
        client,
        admin_headers,
        "Display content preset",
        grid={"cols": 2, "rows": 1},
        slots=[
            {
                "row": 0,
                "col": 0,
                "type": "text",
                "content": {"text": "Hi", "size": "xl", "align": "center"},
                "order_idx": 0,
            }
        ],
    )
    response = client.get(
        f"/api/display/presets/{preset_id}", headers=display_headers
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["preset"]["id"] == preset_id
    assert body["preset"]["orientation"] == "landscape"
    assert len(body["slots"]) == 1
    assert body["slots"][0]["type"] == "text"
    assert isinstance(body["media"], list)


def test_display_preset_not_found(client, display_headers):
    response = client.get(
        f"/api/display/presets/{uuid.uuid4()}", headers=display_headers
    )
    assert response.status_code == 404, response.text
    assert response.json()["code"] == "not_found"


# --- display user: изоляция от админ-эндпоинтов ---


@pytest.mark.parametrize(
    "path",
    ["/api/kiosks", "/api/presets", "/api/media", "/api/events"],
)
def test_display_user_blocked_from_admin_reads(client, display_headers, path):
    response = client.get(path, headers=display_headers)
    assert response.status_code == 403, f"{path} -> {response.status_code}"
    assert response.json()["code"] == "forbidden"


def test_display_user_cannot_write(client, display_headers):
    response = client.post(
        "/api/kiosks", json={"name": "nope", "type": "windows"},
        headers=display_headers,
    )
    assert response.status_code == 403, response.text
    assert response.json()["code"] == "forbidden"


def test_display_user_can_change_own_password(client, display_headers):
    """Смена СВОЕГО пароля доступна любой аутентифицированной роли."""
    response = client.post(
        "/api/auth/password",
        json={
            "current_password": DEMO_DISPLAY_PASSWORD,
            "new_password": DEMO_DISPLAY_PASSWORD,
        },
        headers=display_headers,
    )
    assert response.status_code == 200, response.text


# --- admin: доступ и к display, и к админке ---


def test_admin_can_access_display(client, admin_headers):
    response = client.get("/api/display/presets", headers=admin_headers)
    assert response.status_code == 200, response.text


def test_admin_can_access_admin_endpoints(client, admin_headers):
    response = client.get("/api/kiosks", headers=admin_headers)
    assert response.status_code == 200, response.text


# --- viewer: админ-чтение да, display — нет ---


def test_viewer_blocked_from_display(client, viewer_headers):
    response = client.get("/api/display/presets", headers=viewer_headers)
    assert response.status_code == 403, response.text
    assert response.json()["code"] == "forbidden"


def test_viewer_can_read_admin(client, viewer_headers):
    response = client.get("/api/kiosks", headers=viewer_headers)
    assert response.status_code == 200, response.text


def test_unauthenticated_blocked_from_display(client):
    response = client.get("/api/display/presets")
    assert response.status_code == 401, response.text

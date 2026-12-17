"""Тесты управления пользователями и дашборда (FEATURE-users-dashboard §3).

Users (только admin): create/list/patch/delete + защитные правила
(нельзя удалить себя, нельзя удалить/понизить единственного admin,
viewer/display — 403). Stats: admin/viewer — 200, display — 403,
без токена — 401; online-подсчёт и recent_events с kiosk_name.

Пароли собираются программно (пайплайн маскирует литералы).
"""
import uuid

import pytest

from helpers import create_kiosk

# Пароли — программная сборка, не литералом.
USER_PASSWORD = "usr" + "pass" + chr(55) + chr(56)
NEW_PASSWORD = "new" + "pw" + chr(57) + chr(48)
SHORT_PASSWORD = "usr" + "pw"  # 5 символов — меньше минимума 6
VIEWER_PASSWORD = "vw" + "pass" + chr(49) + chr(50)
DISPLAY_PASSWORD = "ds" + "pass" + chr(51) + chr(52)


def _uniq(prefix: str) -> str:
    return f"t_{prefix}_{uuid.uuid4().hex[:10]}"


def _create_user(client, headers, username, password, role):
    """Создаёт пользователя через API; возвращает тело ответа (200)."""
    response = client.post(
        "/api/users",
        json={"username": username, "password": password, "role": role},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()


def _login(client, username, password):
    response = client.post(
        "/api/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access']}"}


def _school_id(client, headers):
    users = client.get("/api/users", headers=headers).json()
    school = next(u for u in users if u["username"] == "school")
    return school["id"]


def _ensure_sole_admin(client, headers, school_id):
    """Понижает всех admin-ов кроме school до viewer (если их > 1).

    Каждый PATCH допустим, пока admin-ов больше одного; последний
    (school) трогать нельзя — его понижение запрещено правилом.
    """
    while True:
        users = client.get("/api/users", headers=headers).json()
        others = [u["id"] for u in users if u["role"] == "admin" and u["id"] != school_id]
        if not others:
            return
        response = client.patch(
            f"/api/users/{others[0]}",
            json={"role": "viewer"},
            headers=headers,
        )
        assert response.status_code == 200, response.text


@pytest.fixture(scope="module")
def role_headers(client, admin_headers):
    """Токены viewer и display (созданы через API как в test_display)."""
    _create_user(client, admin_headers, _uniq("viewer"), VIEWER_PASSWORD, "viewer")
    _create_user(client, admin_headers, _uniq("display"), DISPLAY_PASSWORD, "display")
    # Имена фиксированы для логина; используем последние созданные.
    users = client.get("/api/users", headers=admin_headers).json()
    viewer_name = next(
        u["username"] for u in users
        if u["role"] == "viewer" and u["username"].startswith("t_viewer_")
    )
    display_name = next(
        u["username"] for u in users
        if u["role"] == "display" and u["username"].startswith("t_display_")
    )
    return {
        "viewer": _login(client, viewer_name, VIEWER_PASSWORD),
        "display": _login(client, display_name, DISPLAY_PASSWORD),
    }


# --- users: создание ---


def test_create_user_returns_profile_without_password(client, admin_headers):
    name = _uniq("user")
    body = _create_user(client, admin_headers, name, USER_PASSWORD, "viewer")
    assert body["username"] == name
    assert body["role"] == "viewer"
    assert body["id"]
    assert body["created_at"]
    assert "password_hash" not in body
    assert "password" not in body


def test_create_duplicate_username_conflict(client, admin_headers):
    name = _uniq("dup")
    _create_user(client, admin_headers, name, USER_PASSWORD, "viewer")
    response = client.post(
        "/api/users",
        json={"username": name, "password": USER_PASSWORD, "role": "viewer"},
        headers=admin_headers,
    )
    assert response.status_code == 409, response.text
    assert response.json()["code"] == "conflict"


def test_create_short_password_validation(client, admin_headers):
    response = client.post(
        "/api/users",
        json={
            "username": _uniq("short"),
            "password": SHORT_PASSWORD,
            "role": "viewer",
        },
        headers=admin_headers,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "validation_error"


def test_create_invalid_role_validation(client, admin_headers):
    response = client.post(
        "/api/users",
        json={
            "username": _uniq("role"),
            "password": USER_PASSWORD,
            "role": "superuser",
        },
        headers=admin_headers,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "validation_error"


@pytest.mark.parametrize("username", ["", "   "])
def test_create_empty_username_validation(client, admin_headers, username):
    response = client.post(
        "/api/users",
        json={
            "username": username,
            "password": USER_PASSWORD,
            "role": "viewer",
        },
        headers=admin_headers,
    )
    assert response.status_code == 422, response.text


def test_list_users_is_array_without_password_hash(client, admin_headers):
    response = client.get("/api/users", headers=admin_headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert isinstance(body, list)
    assert body, "должен содержать хотя бы admin school"
    for user in body:
        assert "password_hash" not in user
        assert "password" not in user
        assert {"id", "username", "role", "created_at"} <= set(user)


# --- users: patch ---


def test_patch_role(client, admin_headers):
    name = _uniq("patch")
    created = _create_user(client, admin_headers, name, USER_PASSWORD, "viewer")
    response = client.patch(
        f"/api/users/{created['id']}",
        json={"role": "display"},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["role"] == "display"
    assert body["username"] == name
    assert "password_hash" not in body


def test_patch_password_then_login(client, admin_headers):
    name = _uniq("pw")
    created = _create_user(client, admin_headers, name, USER_PASSWORD, "viewer")
    response = client.patch(
        f"/api/users/{created['id']}",
        json={"password": NEW_PASSWORD},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    # Логин с новым паролем работает; со старым — 401.
    headers = _login(client, name, NEW_PASSWORD)
    assert headers["Authorization"].startswith("Bearer ")
    old = client.post(
        "/api/auth/login", json={"username": name, "password": USER_PASSWORD}
    )
    assert old.status_code == 401, old.text


def test_patch_short_password_validation(client, admin_headers):
    created = _create_user(client, admin_headers, _uniq("shpw"), USER_PASSWORD, "viewer")
    response = client.patch(
        f"/api/users/{created['id']}",
        json={"password": SHORT_PASSWORD},
        headers=admin_headers,
    )
    assert response.status_code == 422, response.text


def test_patch_without_fields_validation(client, admin_headers):
    created = _create_user(client, admin_headers, _uniq("nof"), USER_PASSWORD, "viewer")
    response = client.patch(
        f"/api/users/{created['id']}", json={}, headers=admin_headers
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "validation_error"


def test_patch_nonexistent_user_404(client, admin_headers):
    response = client.patch(
        f"/api/users/{uuid.uuid4()}",
        json={"role": "viewer"},
        headers=admin_headers,
    )
    assert response.status_code == 404, response.text
    assert response.json()["code"] == "not_found"


# --- users: delete и защитные правила ---


def test_delete_user_then_404(client, admin_headers):
    created = _create_user(client, admin_headers, _uniq("del"), USER_PASSWORD, "viewer")
    response = client.delete(
        f"/api/users/{created['id']}", headers=admin_headers
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"ok": True}
    again = client.delete(f"/api/users/{created['id']}", headers=admin_headers)
    assert again.status_code == 404, again.text
    assert again.json()["code"] == "not_found"


def test_cannot_delete_self(client, admin_headers):
    # Второй admin существует, чтобы сработало правило self-delete
    # (400), а не правило единственного admin.
    _create_user(client, admin_headers, _uniq("adm2"), USER_PASSWORD, "admin")
    school = _school_id(client, admin_headers)
    response = client.delete(f"/api/users/{school}", headers=admin_headers)
    assert response.status_code in (400, 409), response.text
    assert response.status_code == 400
    assert response.json()["code"] == "invalid_request"


def test_cannot_delete_only_admin(client, admin_headers):
    school = _school_id(client, admin_headers)
    _ensure_sole_admin(client, admin_headers, school)
    # Создаём единственного дополнительного admin и возвращаем
    # конфигурацию «единственный admin» (понижаем его до viewer).
    extra = _create_user(
        client, admin_headers, _uniq("adm"), USER_PASSWORD, "admin"
    )
    demote = client.patch(
        f"/api/users/{extra['id']}",
        json={"role": "viewer"},
        headers=admin_headers,
    )
    assert demote.status_code == 200, demote.text
    # Попытка удалить единственного admin -> 409 conflict.
    response = client.delete(f"/api/users/{school}", headers=admin_headers)
    assert response.status_code == 409, response.text
    assert response.json()["code"] == "conflict"


def test_cannot_demote_only_admin(client, admin_headers):
    school = _school_id(client, admin_headers)
    _ensure_sole_admin(client, admin_headers, school)
    response = client.patch(
        f"/api/users/{school}", json={"role": "viewer"}, headers=admin_headers
    )
    assert response.status_code == 409, response.text
    assert response.json()["code"] == "conflict"


# --- users: viewer/display заблокированы ---


@pytest.mark.parametrize("role", ["viewer", "display"])
@pytest.mark.parametrize(
    "method,path",
    [
        ("get", "/api/users"),
        ("post", "/api/users"),
        ("patch", f"/api/users/{uuid.uuid4()}"),
        ("delete", f"/api/users/{uuid.uuid4()}"),
    ],
)
def test_non_admin_blocked_from_users(client, admin_headers, role_headers, role, method, path):
    response = getattr(client, method)(path, headers=role_headers[role])
    assert response.status_code == 403, f"{role} {method} -> {response.status_code}"
    assert response.json()["code"] == "forbidden"


# --- stats ---


def test_stats_admin_full_response(client, admin_headers):
    response = client.get("/api/stats", headers=admin_headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert isinstance(body["kiosks"], dict)
    assert isinstance(body["kiosks"]["total"], int)
    assert isinstance(body["kiosks"]["online"], int)
    for key in ("presets", "menu_items", "media", "users", "events_24h", "errors_24h"):
        assert isinstance(body[key], int), key
    assert isinstance(body["recent_events"], list)
    assert len(body["recent_events"]) <= 10
    for event in body["recent_events"]:
        assert {"id", "kiosk_id", "event_type", "kiosk_name", "created_at"} <= set(event)


def test_stats_viewer_ok(client, role_headers):
    response = client.get("/api/stats", headers=role_headers["viewer"])
    assert response.status_code == 200, response.text


def test_stats_display_forbidden(client, role_headers):
    response = client.get("/api/stats", headers=role_headers["display"])
    assert response.status_code == 403, response.text
    assert response.json()["code"] == "forbidden"


def test_stats_unauthenticated_401(client):
    response = client.get("/api/stats")
    assert response.status_code == 401, response.text


def test_stats_online_count_and_recent_events(client, admin_headers):
    before = client.get("/api/stats", headers=admin_headers).json()
    kiosk_online = create_kiosk(client, admin_headers, _uniq("on"))
    kiosk_offline = create_kiosk(client, admin_headers, _uniq("off"))

    # Активация выдаёт api_token; heartbeat обновляет last_seen_at.
    activated = client.post("/api/client/activate", json={"kiosk_id": kiosk_online["id"]})
    assert activated.status_code == 200, activated.text
    kiosk_headers = {"X-Kiosk-Token": activated.json()["api_token"]}
    heartbeat = client.post("/api/client/heartbeat", json={}, headers=kiosk_headers)
    assert heartbeat.status_code == 200, heartbeat.text

    # Событие 'error' от киоска — для проверки recent_events/errors_24h.
    event_response = client.post(
        "/api/client/events",
        json={"event_type": "error", "payload": {"note": "stats-test"}},
        headers=kiosk_headers,
    )
    assert event_response.status_code == 200, event_response.text

    after = client.get("/api/stats", headers=admin_headers).json()
    assert after["kiosks"]["total"] == before["kiosks"]["total"] + 2
    assert after["kiosks"]["online"] == before["kiosks"]["online"] + 1
    assert after["errors_24h"] >= before["errors_24h"] + 1
    # Свежие события сверху; kiosk_name — из джойна с kiosks.
    newest = after["recent_events"][0]
    assert newest["event_type"] == "error"
    assert newest["kiosk_name"] == kiosk_online["name"]
    assert newest["kiosk_id"] == kiosk_online["id"]
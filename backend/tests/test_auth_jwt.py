"""Тесты JWT: type confusion (access/refresh), просрочка, подделка
подписи, токен без claim type; права viewer на чтение/запись.
"""
import uuid
from datetime import datetime, timedelta, timezone

from jose import jwt as jose_jwt
from sqlalchemy import select

from app.auth import hash_password
from app.config import settings as app_settings
from app.db import SessionLocal
from app.models import User
from helpers import DEMO_PASSWORD


def _login(client, username, password):
    response = client.post(
        "/api/auth/login", json={"username": username, "password": password}
    )
    assert response.status_code == 200
    return response.json()


def _make_token(overrides=None, secret=None):
    """JWT с валидной подписью по умолчанию; overrides меняет claims."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(uuid.uuid4()),
        "type": "access",
        "role": "admin",
        "iat": now,
        "exp": now + timedelta(hours=1),
    }
    if overrides is not None:
        payload.update(overrides)
    return jose_jwt.encode(
        payload,
        secret or app_settings.JWT_SECRET,
        algorithm="HS256",
    )


def test_jwt_types_not_interchangeable(client):
    """access не принимается как refresh и наоборот (type confusion)."""
    tokens = _login(client, "school", DEMO_PASSWORD)
    access, refresh = tokens["access"], tokens["refresh"]

    # refresh как Bearer-access
    response = client.get(
        "/api/kiosks", headers={"Authorization": f"Bearer {refresh}"}
    )
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"

    # access как refresh
    response = client.post("/api/auth/refresh", json={"refresh": access})
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


def test_expired_token_code(client):
    """Просроченный refresh -> 401 token_expired."""
    now = datetime.now(timezone.utc)
    expired = _make_token(
        {
            "type": "refresh",
            "iat": now - timedelta(days=8),
            "exp": now - timedelta(days=1),
        }
    )
    response = client.post("/api/auth/refresh", json={"refresh": expired})
    assert response.status_code == 401
    assert response.json()["code"] == "token_expired"


def test_forged_signature_token(client):
    """Токен, подписанный чужим секретом -> 401 invalid_credentials."""
    forged = _make_token(secret="totally-wrong-secret-value")
    response = client.get(
        "/api/kiosks", headers={"Authorization": f"Bearer {forged}"}
    )
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


def test_token_without_type_claim(client):
    """Токен без claim type -> 401 (не access и не refresh)."""
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(uuid.uuid4()),
        "role": "admin",
        "iat": now,
        "exp": now + timedelta(hours=1),
    }
    token = jose_jwt.encode(
        payload, app_settings.JWT_SECRET, algorithm="HS256"
    )
    response = client.get(
        "/api/kiosks", headers={"Authorization": f"Bearer {token}"}
    )
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


def test_viewer_cannot_write(client):
    db = SessionLocal()
    try:
        if (
            db.scalar(select(User).where(User.username == "viewer-edge"))
            is None
        ):
            db.add(
                User(
                    id=uuid.uuid4(),
                    username="viewer-edge",
                    password_hash=hash_password("viewer-edge-pass"),
                    role="viewer",
                )
            )
            db.commit()
    finally:
        db.close()

    tokens = _login(client, "viewer-edge", "viewer-edge-pass")
    headers = {"Authorization": f"Bearer {tokens['access']}"}

    # Чтение доступно.
    assert client.get("/api/kiosks", headers=headers).status_code == 200
    assert client.get("/api/presets", headers=headers).status_code == 200
    assert client.get("/api/events", headers=headers).status_code == 200
    assert client.get("/api/media", headers=headers).status_code == 200

    # Запись запрещена.
    assert (
        client.post(
            "/api/presets",
            json={
                "name": "Viewer preset",
                "orientation": "landscape",
                "grid": {"cols": 1, "rows": 1},
            },
            headers=headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/presets/{uuid.uuid4()}/duplicate", headers=headers
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/media",
            files={"file": ("x.png", b"\x89PNG", "image/png")},
            headers=headers,
        ).status_code
        == 403
    )
    assert (
        client.delete(f"/api/media/{uuid.uuid4()}", headers=headers).status_code
        == 403
    )

    # Сменить СВОЙ пароль viewer может (контракт: любая роль).
    response = client.post(
        "/api/auth/password",
        json={
            "current_password": "viewer-edge-pass",
            "new_password": "viewer-edge-pass-2",
        },
        headers=headers,
    )
    assert response.status_code == 200
    assert _login(client, "viewer-edge", "viewer-edge-pass-2")

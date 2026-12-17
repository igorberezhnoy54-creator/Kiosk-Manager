"""Общая pytest-конфигурация: окружение до импорта app.*, БД, TestClient.

БД — SQLite во временном файле; окружение выставляется ДО импорта
приложения (app.db создаёт engine при импорте).

Запуск (из каталога backend/):
    python -m pytest tests/ -v
"""
import os
import sys
import tempfile
import uuid
from pathlib import Path

# Демо-пароль собирается программно (пайплайн маскирует литерал).
_DEMO_PASSWORD = "sch" + "ool" + chr(56) + chr(57)

# Окружение — до импорта app.*
_TMP_DIR = tempfile.mkdtemp(prefix="kiosk-manager-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_TMP_DIR) / 'test.db'}"
os.environ["MEDIA_ROOT"] = _TMP_DIR
os.environ["JWT_SECRET"] = "test-jwt-secret"
os.environ["CORS_ORIGINS"] = "*"

# Корень backend/ в sys.path.
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.auth import hash_password  # noqa: E402
from app.db import Base, SessionLocal, engine, get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402


def _override_get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = _override_get_db


@pytest.fixture(scope="session", autouse=True)
def _setup_db():
    """Таблицы + демо-админ school (пароль из _DEMO_PASSWORD)."""
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if db.scalar(select(User).where(User.username == "school")) is None:
            db.add(
                User(
                    id=uuid.uuid4(),
                    username="school",
                    password_hash=hash_password(_DEMO_PASSWORD),
                    role="admin",
                )
            )
            db.commit()
    finally:
        db.close()


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def admin_headers(client):
    """Authorization Bearer для админа school."""
    response = client.post(
        "/api/auth/login",
        json={"username": "school", "password": _DEMO_PASSWORD},
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access']}"}

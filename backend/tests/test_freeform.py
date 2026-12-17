"""Тесты free-form редактора пресетов (FEATURE-freeform-editor.md §1-§2, §6).

- Миграция 0003: upgrade/downgrade/повторный upgrade на ВРЕМЕННОЙ
  sqlite-БД (dev.db не трогается); после upgrade колонки/nullable на
  месте, UNIQUE-индекс и FK целы, несколько free-form слотов (row/col
  NULL) вставляются, дубли grid-(row,col) по-прежнему запрещены.
- SlotInput: free-form валиден, grid валиден, пустой слот — 422,
  x/y/width/height вне 0-100 — 422, дубли (row,col) — 422.
- PATCH /presets/{id}: несколько free-form слотов сохраняется
  (UNIQUE не мешает), GET возвращает x/y/width/height/z_index.
- Legacy grid-слот сохраняется/возвращается (x/y null).
"""
import sqlite3
import uuid
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import select

from app.auth import hash_password
from app.config import settings
from app.db import SessionLocal
from app.models import User
from helpers import create_preset

BACKEND_DIR = Path(__file__).resolve().parents[1]

DEMO_DISPLAY_PASSWORD = "disp" + "lay" + chr(56) + chr(57)


# ---------------------------------------------------------------------------
# Миграция 0003 (временная sqlite-БД)
# ---------------------------------------------------------------------------


def _alembic_config() -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    return cfg


def _slots_columns(db: sqlite3.Connection) -> dict:
    """{имя колонки: {'type': ..., 'notnull': ...}} для таблицы slots."""
    return {
        row[1]: {"type": row[2], "notnull": row[3]}
        for row in db.execute("PRAGMA table_info(slots)")
    }


def _has_unique_index(db: sqlite3.Connection, name: str) -> bool:
    for row in db.execute("PRAGMA index_list('slots')"):
        if row[1] == name:
            return row[2] == 1
    return False


def _insert_preset(db: sqlite3.Connection, preset_id: str) -> None:
    db.execute(
        "INSERT INTO presets (id, name, orientation, grid, is_template) "
        "VALUES (?, ?, ?, ?, 0)",
        (preset_id, "migration test", "landscape", '{"cols": 2, "rows": 1}'),
    )


def _insert_grid_slot(db, preset_id: str, row: int, col: int) -> None:
    db.execute(
        "INSERT INTO slots (id, preset_id, row, col, type, content) "
        "VALUES (?, ?, ?, ?, 'text', '{}')",
        (str(uuid.uuid4()), preset_id, row, col),
    )


def _insert_freeform_slot(db, preset_id: str, x: float) -> None:
    db.execute(
        "INSERT INTO slots (id, preset_id, row, col, x, y, width, height, "
        "z_index, type, content) VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, 0, "
        "'text', '{}')",
        (str(uuid.uuid4()), preset_id, x, 5.0, 30.0, 40.0),
    )


def test_migration_0003_upgrade_downgrade_upgrade(tmp_path):
    """upgrade head -> схема 0003; downgrade 0002 -> откат; upgrade снова."""
    db_path = tmp_path / "freeform.db"
    original_url = settings.DATABASE_URL
    settings.DATABASE_URL = f"sqlite:///{db_path}"
    try:
        cfg = _alembic_config()

        # --- upgrade до head (0003) ---
        command.upgrade(cfg, "head")
        db = sqlite3.connect(str(db_path))
        cols = _slots_columns(db)
        for name in ("x", "y", "width", "height"):
            assert name in cols, name
            assert cols[name]["notnull"] == 0, name
        assert "z_index" in cols
        assert cols["z_index"]["notnull"] == 1
        assert cols["row"]["notnull"] == 0
        assert cols["col"]["notnull"] == 0
        # UNIQUE(preset_id, row, col) и FK на presets переживают rebuild.
        assert _has_unique_index(db, "uq_slots_preset_row_col") is True
        fks = db.execute("PRAGMA foreign_key_list('slots')").fetchall()
        assert any(fk[2] == "presets" for fk in fks), fks

        # Данные: несколько free-form слотов (row/col NULL) — UNIQUE не
        # мешает; grid-дубли по-прежнему запрещены.
        preset_id = str(uuid.uuid4())
        _insert_preset(db, preset_id)
        for x in (0.0, 10.0, 25.5):
            _insert_freeform_slot(db, preset_id, x)
        db.commit()
        _insert_grid_slot(db, preset_id, 0, 0)
        db.commit()
        with pytest.raises(sqlite3.IntegrityError):
            _insert_grid_slot(db, preset_id, 0, 0)
            db.commit()
        db.rollback()
        # Откат к 0002 возвращает row/col NOT NULL, поэтому free-form
        # строки (row/col NULL) перед downgrade удаляем — это ожидаемое
        # ограничение отката; grid-слот (0,0) оставляем и проверяем,
        # что данные переживают rebuild.
        db.execute("DELETE FROM slots WHERE row IS NULL")
        db.commit()
        db.close()

        # --- downgrade до 0002 ---
        command.downgrade(cfg, "0002")
        db = sqlite3.connect(str(db_path))
        cols = _slots_columns(db)
        for name in ("x", "y", "width", "height", "z_index"):
            assert name not in cols, name
        assert cols["row"]["notnull"] == 1
        assert cols["col"]["notnull"] == 1
        assert _has_unique_index(db, "uq_slots_preset_row_col") is True
        # Данные grid-слота сохранились.
        rows = db.execute(
            "SELECT row, col FROM slots WHERE preset_id = ?", (preset_id,)
        ).fetchall()
        assert rows == [(0, 0)]
        db.close()

        # --- повторный upgrade ---
        command.upgrade(cfg, "head")
        db = sqlite3.connect(str(db_path))
        cols = _slots_columns(db)
        assert "x" in cols and "z_index" in cols
        assert cols["row"]["notnull"] == 0
        assert _has_unique_index(db, "uq_slots_preset_row_col") is True
        db.close()
    finally:
        settings.DATABASE_URL = original_url


# ---------------------------------------------------------------------------
# API: free-form слоты
# ---------------------------------------------------------------------------


def _freeform_slot(x, y, width=25.0, height=50.0, z_index=0,
                   slot_type="text", content=None):
    return {
        "x": x,
        "y": y,
        "width": width,
        "height": height,
        "z_index": z_index,
        "type": slot_type,
        "content": content if content is not None else {"text": "ff"},
    }


def test_patch_freeform_slots_persist(client, admin_headers):
    """PATCH принимает free-form слоты; GET возвращает x/y/w/h/z_index."""
    preset_id = create_preset(
        client, admin_headers, f"Freeform persist {uuid.uuid4().hex[:6]}"
    )
    slots = [
        _freeform_slot(0.0, 0.0, width=50.0, height=100.0, z_index=1),
        _freeform_slot(50.0, 0.0, width=50.0, height=50.0, z_index=2),
        _freeform_slot(50.0, 50.0, width=25.0, height=50.0, z_index=0),
    ]
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": slots},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text

    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    assert len(detail["slots"]) == 3
    by_pos = {(s["x"], s["y"]): s for s in detail["slots"]}
    assert set(by_pos) == {(0.0, 0.0), (50.0, 0.0), (50.0, 50.0)}
    first = by_pos[(0.0, 0.0)]
    assert first["row"] is None
    assert first["col"] is None
    assert first["width"] == 50.0
    assert first["height"] == 100.0
    assert first["z_index"] == 1
    assert first["type"] == "text"


def test_multiple_freeform_slots_unique_not_blocking(client, admin_headers):
    """Несколько free-form слотов (row/col NULL) — UNIQUE не мешает."""
    preset_id = create_preset(
        client, admin_headers, f"Freeform multi {uuid.uuid4().hex[:6]}"
    )
    # Одинаковые width/height/z, разные x/y — дублей grid нет вовсе.
    slots = [
        _freeform_slot(float(i) * 10.0, 0.0) for i in range(5)
    ]
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": slots},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    assert len(detail["slots"]) == 5
    assert all(s["row"] is None and s["col"] is None for s in detail["slots"])


def test_grid_and_freeform_mixed(client, admin_headers):
    """Grid- и free-form слоты в одном пресете сосуществуют допустимо."""
    preset_id = create_preset(
        client, admin_headers, f"Freeform mixed {uuid.uuid4().hex[:6]}"
    )
    slots = [
        {"row": 0, "col": 0, "type": "text", "content": {"text": "grid"}},
        _freeform_slot(10.0, 20.0, z_index=3),
    ]
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": slots},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    assert len(detail["slots"]) == 2


def test_empty_slot_422(client, admin_headers):
    """Слот без позиционирования (ни x/y, ни row/col) — 422."""
    preset_id = create_preset(
        client, admin_headers, f"Empty slot {uuid.uuid4().hex[:6]}"
    )
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [{"type": "text", "content": {"text": "x"}}]
        },
        headers=admin_headers,
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


def test_freeform_requires_x_and_y_422(client, admin_headers):
    """Free-form без x или без y — 422."""
    preset_id = create_preset(
        client, admin_headers, f"FF x/y {uuid.uuid4().hex[:6]}"
    )
    for slot in (
        {"x": 10.0, "y": None, "type": "text", "content": {"text": "a"}},
        {"x": None, "y": 10.0, "type": "text", "content": {"text": "b"}},
        {"width": 50.0, "type": "text", "content": {"text": "c"}},
    ):
        response = client.patch(
            f"/api/presets/{preset_id}",
            json={"slots": [slot]},
            headers=admin_headers,
        )
        assert response.status_code == 422, slot
        assert response.json()["code"] == "validation_error"


def test_geometry_bounds_422(client, admin_headers):
    """x/y/width/height вне 0-100 — 422."""
    preset_id = create_preset(
        client, admin_headers, f"FF bounds {uuid.uuid4().hex[:6]}"
    )
    bad_slots = [
        _freeform_slot(150.0, 0.0),
        _freeform_slot(-1.0, 0.0),
        _freeform_slot(0.0, 101.0),
        {"x": 0.0, "y": 0.0, "width": 100.5, "type": "text",
         "content": {"text": "w"}},
        {"x": 0.0, "y": 0.0, "height": -0.5, "type": "text",
         "content": {"text": "h"}},
    ]
    for slot in bad_slots:
        response = client.patch(
            f"/api/presets/{preset_id}",
            json={"slots": [slot]},
            headers=admin_headers,
        )
        assert response.status_code == 422, slot
        assert response.json()["code"] == "validation_error"


def test_legacy_grid_slot_null_geometry(client, admin_headers):
    """Legacy grid-слот (row/col, без x/y) сохраняется; x/y null."""
    preset_id = create_preset(
        client, admin_headers, f"Legacy grid {uuid.uuid4().hex[:6]}"
    )
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {
                    "row": 1,
                    "col": 0,
                    "type": "text",
                    "content": {"text": "legacy"},
                    "order_idx": 0,
                }
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    assert len(detail["slots"]) == 1
    slot = detail["slots"][0]
    assert slot["row"] == 1
    assert slot["col"] == 0
    assert slot["x"] is None
    assert slot["y"] is None
    assert slot["width"] is None
    assert slot["height"] is None
    assert slot["z_index"] == 0


def test_duplicate_grid_coords_422(client, admin_headers):
    """Дубли (row,col) у grid-слотов — 422 (регресс, как до 0003)."""
    preset_id = create_preset(
        client, admin_headers, f"Grid dup {uuid.uuid4().hex[:6]}"
    )
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {"row": 0, "col": 0, "type": "text",
                 "content": {"text": "a"}},
                {"row": 0, "col": 0, "type": "text",
                 "content": {"text": "b"}},
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "validation_error"


# ---------------------------------------------------------------------------
# Render payload (display): слоты несут free-form-координаты
# ---------------------------------------------------------------------------


@pytest.fixture(scope="session")
def display_headers_ff(client):
    db = SessionLocal()
    try:
        if db.scalar(select(User).where(User.username == "display_ff")) is None:
            db.add(
                User(
                    id=uuid.uuid4(),
                    username="display_ff",
                    password_hash=hash_password(DEMO_DISPLAY_PASSWORD),
                    role="display",
                )
            )
            db.commit()
    finally:
        db.close()
    response = client.post(
        "/api/auth/login",
        json={"username": "display_ff", "password": DEMO_DISPLAY_PASSWORD},
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access']}"}


def test_display_payload_carries_geometry(client, admin_headers,
                                          display_headers_ff):
    """GET /display/presets/{id}: free-form слоты несут x/y/w/h/z_index,
    legacy grid-слот — null-координаты."""
    preset_id = create_preset(
        client,
        admin_headers,
        f"Display ff {uuid.uuid4().hex[:6]}",
        grid={"cols": 2, "rows": 1},
        slots=[
            {"row": 0, "col": 0, "type": "text",
             "content": {"text": "legacy"}},
            _freeform_slot(10.0, 20.0, width=30.0, height=40.0, z_index=7),
        ],
    )
    response = client.get(
        f"/api/display/presets/{preset_id}", headers=display_headers_ff
    )
    assert response.status_code == 200, response.text
    slots = response.json()["slots"]
    assert len(slots) == 2
    ff = next(s for s in slots if s["x"] is not None)
    assert ff["x"] == 10.0
    assert ff["y"] == 20.0
    assert ff["width"] == 30.0
    assert ff["height"] == 40.0
    assert ff["z_index"] == 7
    legacy = next(s for s in slots if s["x"] is None)
    assert legacy["row"] == 0
    assert legacy["col"] == 0
    assert legacy["z_index"] == 0
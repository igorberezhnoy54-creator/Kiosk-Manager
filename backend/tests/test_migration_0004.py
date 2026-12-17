"""Миграция 0004 (form_submissions): upgrade/downgrade/повторный
upgrade на ВРЕМЕННОЙ sqlite-БД (dev.db не трогается) —
FEATURE-interactive-screens.md §3.

Разделено из test_interactive.py (правило «>400 строк — разбить»);
логика теста не изменена.
"""
import sqlite3
import uuid
from pathlib import Path

from alembic import command
from alembic.config import Config

from app.config import settings

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _alembic_config() -> Config:
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    return cfg


def _tables(db: sqlite3.Connection) -> list:
    rows = db.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table'"
    ).fetchall()
    return [row[0] for row in rows]


def _submission_columns(db: sqlite3.Connection) -> dict:
    return {
        row[1]: {"type": row[2], "notnull": row[3]}
        for row in db.execute("PRAGMA table_info(form_submissions)")
    }


def _submission_indexes(db: sqlite3.Connection) -> list:
    return [
        row[1]
        for row in db.execute("PRAGMA index_list('form_submissions')")
    ]


def test_migration_0004_upgrade_downgrade_upgrade(tmp_path):
    """upgrade head -> form_submissions; downgrade 0003 -> откат;
    upgrade снова."""
    db_path = tmp_path / "interactive.db"
    original_url = settings.DATABASE_URL
    settings.DATABASE_URL = f"sqlite:///{db_path}"
    try:
        cfg = _alembic_config()

        # --- upgrade до head (включая 0004) ---
        command.upgrade(cfg, "head")
        db = sqlite3.connect(str(db_path))
        assert "form_submissions" in _tables(db)
        cols = _submission_columns(db)
        assert set(cols) == {
            "id",
            "form_id",
            "preset_id",
            "data",
            "form_title",
            "form_fields",
            "created_at",
        }
        assert cols["form_id"]["notnull"] == 1
        # Снимок формы (миграция 0006) — nullable.
        assert cols["form_title"]["notnull"] == 0
        assert cols["form_fields"]["notnull"] == 0
        assert cols["data"]["notnull"] == 1
        assert cols["created_at"]["notnull"] == 1
        assert cols["preset_id"]["notnull"] == 0
        # Индекс (form_id, created_at DESC).
        assert "ix_form_submissions_form_id_created_at" in _submission_indexes(db)
        # FK на presets (ON DELETE SET NULL) есть.
        fks = db.execute(
            "PRAGMA foreign_key_list('form_submissions')"
        ).fetchall()
        assert any(fk[2] == "presets" for fk in fks), fks
        # Вставка ответа: preset_id NULL допустим, form_id — любой uuid
        # (БЕЗ FK).
        db.execute(
            "INSERT INTO form_submissions "
            "(id, form_id, preset_id, data, created_at) "
            "VALUES (?, ?, NULL, '{}', datetime('now'))",
            (str(uuid.uuid4()), str(uuid.uuid4())),
        )
        db.commit()
        db.close()

        # --- downgrade до 0003 ---
        command.downgrade(cfg, "0003")
        db = sqlite3.connect(str(db_path))
        assert "form_submissions" not in _tables(db)
        db.close()

        # --- повторный upgrade ---
        command.upgrade(cfg, "head")
        db = sqlite3.connect(str(db_path))
        assert "form_submissions" in _tables(db)
        assert "ix_form_submissions_form_id_created_at" in _submission_indexes(db)
        db.close()
    finally:
        settings.DATABASE_URL = original_url

"""Страницы пресетов: многостраничные пресеты (FEATURE-pages.md).

Добавляет:
- таблицу pages: preset_id (FK presets.id, CASCADE), name,
  duration_sec (таймер автопереключения, сек.; 0 — выключен),
  position (порядок страницы);
- колонку slots.page_id (UUID NULL, FK pages.id, CASCADE) — страница,
  к которой относится слот.

Backfill: для каждого существующего пресета создаётся страница
«Страница 1» (duration_sec=0, position=0), и все его слоты относятся
к ней. Слоты с page_id=NULL в коде приложения считаются принадлежащими
первой странице.

Колонка добавляется в существующую таблицу через batch_alter_table
(SQLite-совместимо, как 0006). UUID хранится как CHAR(32) на SQLite
(sqlalchemy.Uuid — см. 0001), поэтому backfill использует hex-представление;
ISO-строки дат корректно приводятся обоими диалектами.

Revision ID: 0007
Revises: 0006
Create Date: 2026-12-18
"""
import uuid as _uuid
from datetime import datetime, timezone
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0007"
down_revision: Union[str, None] = "0006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# UUID: sqlalchemy.Uuid — CHAR(32) на SQLite, нативный uuid на PostgreSQL.
UUID_TYPE = sa.Uuid()


def upgrade() -> None:
    op.create_table(
        "pages",
        sa.Column("id", UUID_TYPE, nullable=False),
        sa.Column("preset_id", UUID_TYPE, nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column(
            "duration_sec", sa.Integer(), nullable=False, server_default="0"
        ),
        sa.Column(
            "position", sa.Integer(), nullable=False, server_default="0"
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["preset_id"],
            ["presets.id"],
            name="fk_pages_preset",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    with op.batch_alter_table("slots") as batch_op:
        batch_op.add_column(sa.Column("page_id", UUID_TYPE, nullable=True))
        batch_op.create_foreign_key(
            "fk_slots_page", "pages", ["page_id"], ["id"], ondelete="CASCADE"
        )

    # Backfill: дефолтная страница каждому пресету + её слоты.
    conn = op.get_bind()
    now_iso = datetime.now(timezone.utc).isoformat()
    preset_ids = [
        row[0] for row in conn.execute(sa.text("SELECT id FROM presets"))
    ]
    for preset_id in preset_ids:
        page_id = _uuid.uuid4()
        conn.execute(
            sa.text(
                "INSERT INTO pages (id, preset_id, name, duration_sec,"
                " position, created_at, updated_at)"
                " VALUES (:id, :preset_id, :name, 0, 0, :now, :now)"
            ),
            {
                "id": page_id.hex,
                "preset_id": (
                    preset_id.hex
                    if isinstance(preset_id, _uuid.UUID)
                    else str(preset_id)
                ),
                "name": "Страница 1",
                "now": now_iso,
            },
        )
        conn.execute(
            sa.text("UPDATE slots SET page_id = :page_id WHERE preset_id = :preset_id"),
            {
                "page_id": page_id.hex,
                "preset_id": (
                    preset_id.hex
                    if isinstance(preset_id, _uuid.UUID)
                    else str(preset_id)
                ),
            },
        )


def downgrade() -> None:
    with op.batch_alter_table("slots") as batch_op:
        batch_op.drop_constraint("fk_slots_page", type_="foreignkey")
        batch_op.drop_column("page_id")
    op.drop_table("pages")

"""Initial schema: users, presets, kiosks, slots, media, kiosk_events.

Рукописная миграция по SPEC/02-DATA-MODEL.md (без autogenerate).
UUID PK работают и на SQLite, и на PostgreSQL (sqlalchemy.Uuid).
JSON-колонки: JSONB на PostgreSQL, обычный JSON остальные.
kiosk_events.id — bigserial (на SQLite — INTEGER PRIMARY KEY).

Revision ID: 0001
Revises:
Create Date: 2026-12-15

"""
from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# JSON: JSONB на PostgreSQL, JSON на остальных диалектах.
JSON_TYPE = sa.JSON().with_variant(postgresql.JSONB, "postgresql")

# UUID: sqlalchemy.Uuid — CHAR(32) на SQLite, нативный uuid на PostgreSQL.
UUID_TYPE = sa.Uuid()

# bigint PK с автоинкрементом; на SQLite рендерится как INTEGER
# (rowid alias), на PostgreSQL — BIGSERIAL.
BIG_PK = sa.BigInteger().with_variant(sa.Integer(), "sqlite")


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", UUID_TYPE, nullable=False),
        sa.Column("username", sa.String(length=64), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("username", name="uq_users_username"),
    )

    op.create_table(
        "presets",
        sa.Column("id", UUID_TYPE, nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("orientation", sa.String(length=16), nullable=False),
        sa.Column("grid", JSON_TYPE, nullable=False),
        sa.Column(
            "is_template",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
        sa.Column("created_by", UUID_TYPE, nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name="fk_presets_created_by"
        ),
    )

    op.create_table(
        "kiosks",
        sa.Column("id", UUID_TYPE, nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("type", sa.String(length=16), nullable=False),
        sa.Column("serial", sa.String(length=128), nullable=True),
        sa.Column("api_token", sa.String(length=128), nullable=True),
        sa.Column("preset_id", UUID_TYPE, nullable=True),
        sa.Column("last_seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["preset_id"], ["presets.id"], name="fk_kiosks_preset"
        ),
        sa.UniqueConstraint("serial", name="uq_kiosks_serial"),
        sa.UniqueConstraint("api_token", name="uq_kiosks_api_token"),
    )

    op.create_table(
        "slots",
        sa.Column("id", UUID_TYPE, nullable=False),
        sa.Column("preset_id", UUID_TYPE, nullable=False),
        sa.Column("row", sa.Integer(), nullable=False),
        sa.Column("col", sa.Integer(), nullable=False),
        sa.Column("type", sa.String(length=16), nullable=False),
        sa.Column("content", JSON_TYPE, nullable=False),
        sa.Column(
            "order_idx", sa.Integer(), nullable=False, server_default=sa.text("0")
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["preset_id"],
            ["presets.id"],
            name="fk_slots_preset",
            ondelete="CASCADE",
        ),
    )

    op.create_table(
        "media",
        sa.Column("id", UUID_TYPE, nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=False),
        sa.Column("original_name", sa.String(length=255), nullable=False),
        sa.Column("mime_type", sa.String(length=64), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("path", sa.String(length=512), nullable=False),
        sa.Column("uploaded_by", UUID_TYPE, nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["uploaded_by"], ["users.id"], name="fk_media_uploaded_by"
        ),
    )

    op.create_table(
        "kiosk_events",
        sa.Column("id", BIG_PK, nullable=False, autoincrement=True),
        sa.Column("kiosk_id", UUID_TYPE, nullable=False),
        sa.Column("event_type", sa.String(length=32), nullable=False),
        sa.Column(
            "payload",
            JSON_TYPE,
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["kiosk_id"],
            ["kiosks.id"],
            name="fk_kiosk_events_kiosk",
            ondelete="CASCADE",
        ),
    )

    # Индексы из SPEC/02-DATA-MODEL.md.
    # (UNIQUE kiosks(api_token) и UNIQUE kiosks(serial) созданы
    # выше как unique-ограничения в create_table.)
    op.create_index(
        "uq_slots_preset_row_col",
        "slots",
        ["preset_id", "row", "col"],
        unique=True,
    )
    op.create_index(
        "ix_kiosk_events_kiosk_id_created_at",
        "kiosk_events",
        ["kiosk_id", sa.text("created_at DESC")],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_kiosk_events_kiosk_id_created_at", table_name="kiosk_events"
    )
    op.drop_index("uq_slots_preset_row_col", table_name="slots")
    op.drop_table("kiosk_events")
    op.drop_table("media")
    op.drop_table("slots")
    op.drop_table("kiosks")
    op.drop_table("presets")
    op.drop_table("users")

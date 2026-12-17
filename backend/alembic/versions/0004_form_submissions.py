"""Form submissions (FEATURE-interactive-screens.md §3): таблица
form_submissions — ответы форм, заполняемых посетителями на киосках.

- form_id — uuid NOT NULL, БЕЗ FK (слот формы может измениться,
  ответы сохраняются как история);
- preset_id — uuid FK -> presets, ON DELETE SET NULL, NULLABLE
  (контекст пресета; публичная отправка может не знать пресет);
- data — JSONB (JSON на SQLite) NOT NULL;
- created_at — timestamptz NOT NULL;
- индекс (form_id, created_at DESC) — выборка ответов формы.

Создаётся НОВЫЙ индекс и таблица — существующие таблицы не меняются,
поэтому batch_alter_table не требуется (контракт §2 задачи).

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-17
"""
from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0004"
down_revision: Union[str, None] = "0003"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# JSON: JSONB на PostgreSQL, JSON на остальных диалектах (как 0001).
JSON_TYPE = sa.JSON().with_variant(postgresql.JSONB, "postgresql")

# UUID: sqlalchemy.Uuid — CHAR(32) на SQLite, нативный uuid на PostgreSQL.
UUID_TYPE = sa.Uuid()


def upgrade() -> None:
    op.create_table(
        "form_submissions",
        sa.Column("id", UUID_TYPE, nullable=False),
        sa.Column("form_id", UUID_TYPE, nullable=False),
        sa.Column("preset_id", UUID_TYPE, nullable=True),
        sa.Column("data", JSON_TYPE, nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.ForeignKeyConstraint(
            ["preset_id"],
            ["presets.id"],
            name="fk_form_submissions_preset",
            ondelete="SET NULL",
        ),
    )
    # Выборка ответов формы от свежих к старым (контракт §3).
    op.create_index(
        "ix_form_submissions_form_id_created_at",
        "form_submissions",
        ["form_id", sa.text("created_at DESC")],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_form_submissions_form_id_created_at",
        table_name="form_submissions",
    )
    op.drop_table("form_submissions")
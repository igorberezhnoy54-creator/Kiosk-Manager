"""Снимок вопросов формы внутри ответа (устойчивые таблицы ответов).

Добавляет в form_submissions колонки:
- form_title — varchar(255) NULL (заголовок формы на момент отправки);
- form_fields — JSON NULL (поля [{id, label, type}]).

Снимок пишется при POST /api/forms/{form_id}/submit и используется
GET /api/forms/submissions для построения карты `forms`: таблица
ответов рендерит заголовки-вопросы даже если исходный пресет/слот
позже изменён или удалён. Легаси-ответы (NULL) дополняются живым
обходом слотов при выборке.

Колонки добавляются в существующую таблицу — batch_alter_table
(SQLite-совместимо).

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-17
"""
from typing import Sequence, Union

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0006"
down_revision: Union[str, None] = "0005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# JSON: JSONB на PostgreSQL, JSON на остальных диалектах (как 0004).
JSON_TYPE = sa.JSON().with_variant(postgresql.JSONB, "postgresql")


def upgrade() -> None:
    with op.batch_alter_table("form_submissions") as batch_op:
        batch_op.add_column(
            sa.Column("form_title", sa.String(length=255), nullable=True)
        )
        batch_op.add_column(
            sa.Column("form_fields", JSON_TYPE, nullable=True)
        )


def downgrade() -> None:
    with op.batch_alter_table("form_submissions") as batch_op:
        batch_op.drop_column("form_fields")
        batch_op.drop_column("form_title")

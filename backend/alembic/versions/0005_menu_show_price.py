"""Видимость цены блюда (по-позиционное скрытие цены).

Добавляет в menu_items колонку show_price (Boolean, NOT NULL, default
true) — показывает или скрывает цену конкретной позиции на меню-доске
(веб-вьюер виджета `menu`). Существующие записи получают true.

Колонка добавляется в существующую таблицу — batch_alter_table
(SQLite-совместимо).

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-17
"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0005"
down_revision: Union[str, None] = "0004"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("menu_items") as batch_op:
        batch_op.add_column(
            sa.Column(
                "show_price",
                sa.Boolean(),
                nullable=False,
                server_default=sa.true(),
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("menu_items") as batch_op:
        batch_op.drop_column("show_price")

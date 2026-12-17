"""Free-form slots (FEATURE-freeform-editor.md §1): позиционирование
x/y/width/height (% канваса) и z_index для таблицы slots; row/col
стали NULLABLE (free-form слоты их не используют).

SQLite: batch_alter_table (table rebuild). При rebuild Alembic
рефлектит и пересоздаёт PK/FK/UNIQUE-ограничения, но UNIQUE-индекс
uq_slots_preset_row_col (создан отдельным CREATE UNIQUE INDEX в 0001)
надёжно сохранять самим: снимаем индекс ДО rebuild и создаём заново
ПОСЛЕ него — констрейнт UNIQUE(preset_id, row, col) остаётся intact
(у free-form слотов row/col = NULL; в SQL несколько NULL не
конфликтуют, поэтому несколько свободных элементов в пресете
допустимы).

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-17
"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0003"
down_revision: Union[str, None] = "0002"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Индекс снимаем до rebuild: после пересоздания таблицы Alembic
    # batch-рефлектит его, но явный drop/create не оставляет doubt.
    op.drop_index("uq_slots_preset_row_col", table_name="slots")

    with op.batch_alter_table("slots") as batch_op:
        # Проценты 0-100 относительно канваса (FEATURE-freeform-editor.md §1).
        batch_op.add_column(sa.Column("x", sa.REAL(), nullable=True))
        batch_op.add_column(sa.Column("y", sa.REAL(), nullable=True))
        batch_op.add_column(sa.Column("width", sa.REAL(), nullable=True))
        batch_op.add_column(sa.Column("height", sa.REAL(), nullable=True))
        # Порядок слоя (больше = выше).
        batch_op.add_column(
            sa.Column(
                "z_index",
                sa.Integer(),
                nullable=False,
                server_default=sa.text("0"),
            )
        )
        # Grid-координаты стали опциональными (free-form: row/col = NULL).
        batch_op.alter_column("row", existing_type=sa.INTEGER(), nullable=True)
        batch_op.alter_column("col", existing_type=sa.INTEGER(), nullable=True)

    # Восстанавливаем UNIQUE(preset_id, row, col) — имя и состав индекса
    # как в 0001.
    op.create_index(
        "uq_slots_preset_row_col",
        "slots",
        ["preset_id", "row", "col"],
        unique=True,
    )


def downgrade() -> None:
    # Откат к схеме 0002: вернуть row/col NOT NULL, убрать free-form
    # колонки и восстановить UNIQUE-индекс. На БД с free-form слотами
    # (row/col NULL) NOT NULL обратно не появится — это ожидаемое
    # поведение отката; на чистой/legacy-БД откат проходит полностью.
    op.drop_index("uq_slots_preset_row_col", table_name="slots")

    with op.batch_alter_table("slots") as batch_op:
        batch_op.alter_column("row", existing_type=sa.INTEGER(), nullable=False)
        batch_op.alter_column("col", existing_type=sa.INTEGER(), nullable=False)
        batch_op.drop_column("z_index")
        batch_op.drop_column("height")
        batch_op.drop_column("width")
        batch_op.drop_column("y")
        batch_op.drop_column("x")

    op.create_index(
        "uq_slots_preset_row_col",
        "slots",
        ["preset_id", "row", "col"],
        unique=True,
    )

"""Menu items (FEATURE-widgets-menu.md §3): таблица menu_items.

Рукописная миграция (без autogenerate) по контракту FEATURE-widgets-menu.md:
create_table menu_items + индекс (category, position) + FK на media.id.
UUID PK работают и на SQLite, и на PostgreSQL (sqlalchemy.Uuid), как и в 0001.

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-16

"""
from typing import Sequence, Union

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0002"
down_revision: Union[str, None] = "0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# UUID: sqlalchemy.Uuid — CHAR(32) на SQLite, нативный uuid на PostgreSQL.
UUID_TYPE = sa.Uuid()


def upgrade() -> None:
    op.create_table(
        "menu_items",
        sa.Column("id", UUID_TYPE, nullable=False),
        sa.Column("category", sa.String(length=64), nullable=False),
        sa.Column("name", sa.String(length=128), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "price",
            sa.Numeric(precision=10, scale=2),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "is_available",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column(
            "position",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        # Фото блюда: FK -> media.id (связь от menu_items к media).
        sa.Column("image_media_id", UUID_TYPE, nullable=True),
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
            ["image_media_id"], ["media.id"], name="fk_menu_items_image_media"
        ),
    )

    # Индекс из FEATURE-widgets-menu.md §3: сортировка внутри категории.
    op.create_index(
        "ix_menu_items_category_position",
        "menu_items",
        ["category", "position"],
    )


def downgrade() -> None:
    op.drop_index("ix_menu_items_category_position", table_name="menu_items")
    op.drop_table("menu_items")
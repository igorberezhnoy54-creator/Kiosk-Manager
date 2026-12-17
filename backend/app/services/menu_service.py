"""Хелперы меню столовой (FEATURE-widgets-menu.md §3).

Используются админ-эндпоинтами (/api/menu-items) и веб-вьюером
(/api/display/menu-items): выборка блюд (опционально по категории),
список уникальных категорий и резолв image_url.
"""
import uuid
from typing import List, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Media, MenuItem
from app.schemas.menu import MenuItemOut


def list_menu_items(
    db: Session, category: Optional[str] = None
) -> List[MenuItem]:
    """Блюда меню, опционально отфильтрованные по категории.

    Сортировка: category, затем position (порядок внутри категории).
    """
    stmt = select(MenuItem)
    if category:
        stmt = stmt.where(MenuItem.category == category)
    return list(
        db.scalars(stmt.order_by(MenuItem.category, MenuItem.position)).all()
    )


def list_categories(db: Session) -> List[str]:
    """Уникальные категории, отсортированные по min(position) внутри
    категории (при равенстве — по имени категории)."""
    rows = db.execute(
        select(MenuItem.category)
        .group_by(MenuItem.category)
        .order_by(func.min(MenuItem.position), MenuItem.category)
    ).all()
    return [row[0] for row in rows]


def resolve_image_url(db: Session, item: MenuItem) -> Optional[str]:
    """"/media/<filename>" если image_media_id задан и медиа существует,
    иначе null (висячая ссылка не должна ломать выдачу)."""
    if item.image_media_id is None:
        return None
    media = db.get(Media, item.image_media_id)
    if media is None:
        return None
    return f"/media/{media.filename}"


def menu_item_out(db: Session, item: MenuItem) -> MenuItemOut:
    """MenuItemOut из модели с резолвнутым image_url."""
    return MenuItemOut(
        id=item.id,
        category=item.category,
        name=item.name,
        description=item.description,
        price=item.price,
        is_available=item.is_available,
        show_price=item.show_price,
        position=item.position,
        image_media_id=item.image_media_id,
        image_url=resolve_image_url(db, item),
        created_at=item.created_at,
        updated_at=item.updated_at,
    )
"""CRUD меню столовой (FEATURE-widgets-menu.md §3).

Чтение — роли админ-панели (admin, viewer); запись — только admin.
Веб-вьюер (роль display) читает блюда через GET /api/display/menu-items.
Удаление блюда не ломает media (связь идёт от menu_items к media).
"""
import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy.exc import IntegrityError

from app.auth import AdminPanelUser, AdminUser, DbSession
from app.models import Media, MenuItem
from app.schemas.auth import OkResponse
from app.schemas.menu import MenuItemCreate, MenuItemOut, MenuItemUpdate
from app.services import menu_service

router = APIRouter(prefix="/menu-items", tags=["menu"])


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code, detail={"detail": detail, "code": code}
    )


def _get_menu_item_or_404(db, item_id: uuid.UUID) -> MenuItem:
    item = db.get(MenuItem, item_id)
    if item is None:
        raise _error(404, "Menu item not found", "not_found")
    return item


def _check_image_media_exists(db, image_media_id: Optional[uuid.UUID]) -> None:
    """image_media_id должен ссылаться на существующее медиа.

    Без проверки FK привёл бы к IntegrityError на commit -> 500.
    """
    if image_media_id is not None and db.get(Media, image_media_id) is None:
        raise _error(404, "Image media not found", "not_found")


def _commit_or_conflict(db) -> None:
    """commit с обработкой FK/UNIQUE-конфликтов -> 409 вместо 500."""
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _error(
            409,
            "Menu item data conflicts with an existing record",
            "conflict",
        )


@router.get("", response_model=list[MenuItemOut])
def list_menu_items(
    db: DbSession,
    user: AdminPanelUser,
    category: Optional[str] = Query(default=None),
) -> list[MenuItemOut]:
    """Список блюд; query category — фильтр по категории."""
    items = menu_service.list_menu_items(db, category)
    return [menu_service.menu_item_out(db, item) for item in items]


@router.get("/categories", response_model=list[str])
def list_categories(db: DbSession, user: AdminPanelUser) -> list[str]:
    """Уникальные категории (для фильтров), order by min(position)."""
    return menu_service.list_categories(db)


@router.post("", response_model=MenuItemOut)
def create_menu_item(
    body: MenuItemCreate, admin: AdminUser, db: DbSession
) -> MenuItemOut:
    _check_image_media_exists(db, body.image_media_id)
    item = MenuItem(
        category=body.category,
        name=body.name,
        description=body.description,
        price=body.price,
        is_available=body.is_available,
        show_price=body.show_price,
        position=body.position,
        image_media_id=body.image_media_id,
    )
    db.add(item)
    _commit_or_conflict(db)
    db.refresh(item)
    return menu_service.menu_item_out(db, item)


@router.patch("/{item_id}", response_model=MenuItemOut)
def update_menu_item(
    item_id: uuid.UUID, body: MenuItemUpdate, admin: AdminUser, db: DbSession
) -> MenuItemOut:
    item = _get_menu_item_or_404(db, item_id)
    data = body.model_dump(exclude_unset=True)
    # Явный null для не-NULL-полей — ошибка валидации; иначе setattr
    # записал бы NULL и commit упал с IntegrityError -> 500.
    for field in (
        "category",
        "name",
        "price",
        "is_available",
        "position",
        "show_price",
    ):
        if field in data and data[field] is None:
            raise _error(
                422, f"Field '{field}' cannot be null", "validation_error"
            )
    if "image_media_id" in data:
        _check_image_media_exists(db, data["image_media_id"])
    for field, value in data.items():
        setattr(item, field, value)
    _commit_or_conflict(db)
    db.refresh(item)
    return menu_service.menu_item_out(db, item)


@router.delete("/{item_id}", response_model=OkResponse)
def delete_menu_item(
    item_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> OkResponse:
    item = _get_menu_item_or_404(db, item_id)
    db.delete(item)
    db.commit()
    return OkResponse()
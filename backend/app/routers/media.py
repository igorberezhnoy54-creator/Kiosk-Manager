"""Медиа: список, загрузка (multipart), удаление.

Загрузка — только admin; проверка MIME (image/*, video/*) и размера
(MAX_UPLOAD_BYTES) — в services/media_service.py.
Файлы отдаёт nginx по /media/<filename> (вне бэкенда).
Удаление запрещено (409), если на медиа ссылаются слоты image/video
или фото блюд menu_items.image_media_id.
"""
import uuid

from fastapi import APIRouter, File, HTTPException, UploadFile

from app.auth import AdminPanelUser, AdminUser, DbSession
from app.models import Media, MenuItem, Slot
from app.schemas.auth import OkResponse
from app.schemas.media import MediaOut
from app.services import media_service
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

router = APIRouter(prefix="/media", tags=["media"])


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code, detail={"detail": detail, "code": code}
    )


def _is_media_referenced(db, media: Media) -> bool:
    """Есть ли слот, ссылающийся на это медиа.

    Ссылки хранятся внутри JSON content слотов (без FK), поэтому
    удалять медиа с активными ссылками нельзя — иначе слоты получат
    висячий media_id, а клиентский preset не найдёт файл.
    Ссылаются:
    - image/video-слоты: content["media_id"];
    - slideshow-слоты: content["media_ids"] — слайд-шоу рендерит
      картинки именно из media[] по media_id (FEATURE-widgets-menu.md
      §1; построение payload включает эти ссылки в выборку media —
      services/preset_service.py), так что его ссылки защищаем тем же
      образом, иначе удаление медиа ломает рендер слайд-шоу на клиентах.
    """
    media_id_str = str(media.id)
    slots = db.scalars(
        select(Slot).where(Slot.type.in_(("image", "video", "slideshow")))
    ).all()
    for slot in slots:
        content = slot.content or {}
        if slot.type == "slideshow":
            media_ids = content.get("media_ids")
            if isinstance(media_ids, list) and any(
                isinstance(item, str) and item == media_id_str
                for item in media_ids
            ):
                return True
        else:
            reference = content.get("media_id")
            if isinstance(reference, str) and reference == media_id_str:
                return True
    return False


def _is_media_used_by_menu_items(db, media: Media) -> bool:
    """Есть ли блюдо меню, ссылающееся на это медиа (фото блюда).

    В отличие от media_id в JSON-контенте слотов, здесь настоящая FK
    (menu_items.image_media_id -> media.id): удалять такое медиа нельзя,
    иначе у блюд останется висячая ссылка (FEATURE-widgets-menu.md §3).
    """
    return (
        db.scalar(
            select(MenuItem.id)
            .where(MenuItem.image_media_id == media.id)
            .limit(1)
        )
        is not None
    )


@router.get("", response_model=list[MediaOut])
def list_media(db: DbSession, user: AdminPanelUser) -> list[Media]:
    return list(
        db.scalars(select(Media).order_by(Media.created_at.desc())).all()
    )


@router.post("", response_model=MediaOut)
def upload_media(
    admin: AdminUser, db: DbSession, file: UploadFile = File(...)
) -> Media:
    """Загрузка файла. Синхронная сигнатура: FastAPI выполнит её
    в threadpool, не блокируя event loop на чтении больших файлов."""
    return media_service.save_upload(file, db, admin.id)


@router.delete("/{media_id}", response_model=OkResponse)
def delete_media(
    media_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> OkResponse:
    media = db.get(Media, media_id)
    if media is None:
        raise _error(404, "Media not found", "not_found")
    if _is_media_referenced(db, media) or _is_media_used_by_menu_items(
        db, media
    ):
        raise _error(
            409,
            "Media is referenced by preset slots or menu items "
            "and cannot be deleted",
            "conflict",
        )
    db.delete(media)
    try:
        db.commit()
    except IntegrityError:
        # Гонка: между проверкой ссылок и commit параллельный запрос
        # мог создать блюдо с image_media_id == media.id (FK
        # fk_menu_items_image_media без ondelete). Конфликт -> 409,
        # не 500 (паттерн _commit_or_conflict в routers/kiosks.py).
        db.rollback()
        raise _error(
            409,
            "Media is referenced by preset slots or menu items "
            "and cannot be deleted",
            "conflict",
        )
    # Файл удаляем с диска только после надёжного удаления записи БД:
    # при обратном порядке сбой commit оставил бы запись без файла.
    media_service.delete_media_file(media)
    return OkResponse()

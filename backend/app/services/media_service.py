"""Сохранение медиафайлов: файловая система + метаданные в БД.

Правила (SPEC/02, SPEC/06):
- файлы в MEDIA_ROOT, имя = uuid4().hex + ext;
- MIME только image/* и video/*, иначе 415 unsupported_media_type;
- расширение файла выводится из MIME-типа (server-controlled), а НЕ из
  имени файла клиента — защита от stored-XSS (файл x.html с MIME
  image/png сохранится как .png и отдаётся nginx как картинка, а не HTML);
- типы вне whitelist расширений (включая image/svg+xml — SVG способён
  исполнять скрипты) отклоняются 415;
- размер не более MAX_UPLOAD_BYTES, иначе 413 file_too_large.
Отдача /media/ — на nginx (вне бэкенда).
"""
import os
import uuid
from pathlib import Path
from typing import Optional

from fastapi import HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.config import settings
from app.models import Media

ALLOWED_MIME_PREFIXES = ("image/", "video/")

_CHUNK_SIZE = 1024 * 1024  # 1 MB

# Whitelist безопасных расширений медиа. Всё остальное (svg, html, xml, …)
# не допускается — см. _pick_extension.
_SAFE_MEDIA_EXTENSIONS = frozenset(
    {
        # image
        ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".avif",
        ".tiff", ".heic", ".heif",
        # video
        ".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi", ".mpg",
        ".mpeg", ".ogv", ".ogg", ".3gp", ".flv", ".wmv",
    }
)

# MIME-подтип → расширение (для случаев, когда имя подтипа отличается
# от традиционного расширения: video/quicktime → .mov,
# video/x-matroska → .mkv). Подтипы svg/svg+xml/html/xml намеренно
# отсутствуют в карте → 415.
_SUBTYPE_TO_EXT = {
    "png": ".png",
    "jpeg": ".jpg",
    "jpg": ".jpg",
    "pjpeg": ".jpg",
    "gif": ".gif",
    "webp": ".webp",
    "bmp": ".bmp",
    "x-ms-bmp": ".bmp",
    "avif": ".avif",
    "tiff": ".tiff",
    "heic": ".heic",
    "heif": ".heif",
    "mp4": ".mp4",
    "m4v": ".m4v",
    "x-m4v": ".m4v",
    "quicktime": ".mov",
    "webm": ".webm",
    "x-matroska": ".mkv",
    "x-mkv": ".mkv",
    "x-msvideo": ".avi",
    "avi": ".avi",
    "mpeg": ".mpg",
    "mpg": ".mpg",
    "x-mpeg": ".mpg",
    "ogg": ".ogv",
    "theora": ".ogv",
    "vorbis": ".ogv",
    "3gpp": ".3gp",
    "3gpp2": ".3gp",
    "x-flv": ".flv",
    "x-ms-wmv": ".wmv",
    "wmv": ".wmv",
}


def _pick_extension(content_type: str, original_name: Optional[str]) -> str:
    """Безопасное расширение по MIME-типу (server-controlled).

    Имя файла клиента НЕ используется для расширения (защита от
    stored-XSS). Возвращает расширение из whitelist; для недопустимых
    типов (включая image/svg+xml) поднимает 415 unsupported_media_type.
    """
    subtype = content_type.split("/", 1)[-1].split(";")[0].strip().lower()
    ext = _SUBTYPE_TO_EXT.get(subtype)
    if ext is None or ext not in _SAFE_MEDIA_EXTENSIONS:
        raise HTTPException(
            status_code=415,
            detail={
                "detail": f"Unsupported media type: {content_type}",
                "code": "unsupported_media_type",
            },
        )
    return ext


def save_upload(
    file: UploadFile, db: Session, uploaded_by: Optional[uuid.UUID]
) -> Media:
    """Сохраняет загруженный файл и создаёт запись media в БД."""
    content_type = (file.content_type or "").lower()
    if not content_type.startswith(ALLOWED_MIME_PREFIXES):
        raise HTTPException(
            status_code=415,
            detail={
                "detail": f"Unsupported media type: {content_type or 'unknown'}",
                "code": "unsupported_media_type",
            },
        )

    os.makedirs(settings.MEDIA_ROOT, exist_ok=True)
    ext = _pick_extension(content_type, file.filename)
    filename = uuid.uuid4().hex + ext
    dest = Path(settings.MEDIA_ROOT) / filename

    # Потоковая запись с контролем размера (лениво, без 200 MB в памяти).
    size = 0
    try:
        with dest.open("wb") as out:
            while True:
                chunk = file.file.read(_CHUNK_SIZE)
                if not chunk:
                    break
                size += len(chunk)
                if size > settings.MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail={
                            "detail": (
                                "File exceeds the maximum allowed size "
                                f"of {settings.MAX_UPLOAD_BYTES} bytes"
                            ),
                            "code": "file_too_large",
                        },
                    )
                out.write(chunk)
    except HTTPException:
        dest.unlink(missing_ok=True)
        raise
    except OSError:
        dest.unlink(missing_ok=True)
        raise

    media = Media(
        filename=filename,
        original_name=file.filename or filename,
        mime_type=content_type,
        size_bytes=size,
        path=filename,
        uploaded_by=uploaded_by,
    )
    db.add(media)
    db.commit()
    db.refresh(media)
    return media


def delete_media_file(media: Media) -> None:
    """Удаляет файл с диска (если он ещё есть)."""
    path = Path(settings.MEDIA_ROOT) / media.path
    try:
        path.unlink(missing_ok=True)
    except OSError:
        pass

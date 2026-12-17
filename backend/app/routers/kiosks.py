"""CRUD киосков + rotate-token (SPEC/03-API.md, раздел Киоски).

Чтение — любой аутентифицированный (admin или viewer);
запись — только admin (иначе 403 forbidden).
"""
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError

from app.auth import AdminPanelUser, AdminUser, DbSession
from app.models import Kiosk, Preset
from app.models.kiosks import ONLINE_WINDOW_SECONDS
from app.schemas.auth import OkResponse
from app.schemas.kiosk import KioskCreate, KioskOut, KioskUpdate, RotateTokenResponse

router = APIRouter(prefix="/kiosks", tags=["kiosks"])


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code, detail={"detail": detail, "code": code}
    )


def _get_kiosk_or_404(db, kiosk_id: uuid.UUID) -> Kiosk:
    kiosk = db.get(Kiosk, kiosk_id)
    if kiosk is None:
        raise _error(404, "Kiosk not found", "not_found")
    return kiosk


def _check_serial_free(db, serial: Optional[str], exclude_id=None) -> None:
    if not serial:
        return
    stmt = select(Kiosk).where(Kiosk.serial == serial)
    if exclude_id is not None:
        stmt = stmt.where(Kiosk.id != exclude_id)
    if db.scalar(stmt) is not None:
        raise _error(
            409, f"Serial '{serial}' is already used by another kiosk", "conflict"
        )


def _normalize_serial(serial: Optional[str]) -> Optional[str]:
    """Пустой/состоящий из пробелов serial -> None.

    Иначе несколько киосков с serial="" нарушают UNIQUE kiosks.serial
    (_check_serial_free пустые строки пропускает), и второй INSERT
    падает с IntegrityError -> 500. NULL в UNIQUE-колонке допускает
    множество пустых значений.
    """
    if serial is None:
        return None
    return serial.strip() or None


def _check_preset_exists(db, preset_id: Optional[uuid.UUID]) -> None:
    if preset_id is not None and db.get(Preset, preset_id) is None:
        raise _error(404, "Preset not found", "not_found")


def _commit_or_conflict(db) -> None:
    """commit с обработкой UNIQUE/FK-конфликтов -> 409 вместо 500.

    Пред-проверки (serial, preset) не атомарны: параллельные запросы
    могут обе пройти проверку, и одна из них упадёт на ограничении БД.
    """
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise _error(
            409,
            "Kiosk data conflicts with an existing record",
            "conflict",
        )


@router.get("", response_model=list[KioskOut])
def list_kiosks(
    db: DbSession,
    user: AdminPanelUser,
    search: Optional[str] = Query(default=None, description="Поиск по имени"),
    type: Optional[Literal["windows", "android"]] = Query(default=None),
    online: Optional[bool] = Query(default=None),
) -> list[Kiosk]:
    stmt = select(Kiosk)
    if search:
        # Экранируем LIKE-символы, иначе '%'/'_' из поиска работают
        # как wildcards и строка ищет не буквально.
        escaped = (
            search.replace("\\", "\\\\")
            .replace("%", "\\%")
            .replace("_", "\\_")
        )
        stmt = stmt.where(Kiosk.name.ilike(f"%{escaped}%", escape="\\"))
    if type is not None:
        stmt = stmt.where(Kiosk.type == type)
    if online is not None:
        cutoff = datetime.now(timezone.utc) - timedelta(
            seconds=ONLINE_WINDOW_SECONDS
        )
        if online:
            stmt = stmt.where(Kiosk.last_seen_at > cutoff)
        else:
            stmt = stmt.where(
                or_(Kiosk.last_seen_at.is_(None), Kiosk.last_seen_at <= cutoff)
            )
    return list(db.scalars(stmt.order_by(Kiosk.created_at)).all())


@router.post("", response_model=KioskOut)
def create_kiosk(body: KioskCreate, admin: AdminUser, db: DbSession) -> Kiosk:
    serial = _normalize_serial(body.serial)
    _check_serial_free(db, serial)
    _check_preset_exists(db, body.preset_id)
    kiosk = Kiosk(
        name=body.name,
        type=body.type,
        serial=serial,
        preset_id=body.preset_id,
    )
    db.add(kiosk)
    _commit_or_conflict(db)
    db.refresh(kiosk)
    return kiosk


@router.get("/{kiosk_id}", response_model=KioskOut)
def get_kiosk(
    kiosk_id: uuid.UUID, user: AdminPanelUser, db: DbSession
) -> Kiosk:
    return _get_kiosk_or_404(db, kiosk_id)


@router.patch("/{kiosk_id}", response_model=KioskOut)
def update_kiosk(
    kiosk_id: uuid.UUID, body: KioskUpdate, admin: AdminUser, db: DbSession
) -> Kiosk:
    kiosk = _get_kiosk_or_404(db, kiosk_id)
    data = body.model_dump(exclude_unset=True)
    # Явный null для не-NULL-полей — ошибка валидации; иначе setattr
    # записал бы NULL и commit упал с IntegrityError -> 500.
    for field in ("name", "type"):
        if field in data and data[field] is None:
            raise _error(
                422, f"Field '{field}' cannot be null", "validation_error"
            )
    if "serial" in data:
        serial = _normalize_serial(data["serial"])
        data["serial"] = serial
        _check_serial_free(db, serial, exclude_id=kiosk.id)
    if "preset_id" in data:
        _check_preset_exists(db, data["preset_id"])
    for field, value in data.items():
        setattr(kiosk, field, value)
    _commit_or_conflict(db)
    db.refresh(kiosk)
    return kiosk


@router.delete("/{kiosk_id}", response_model=OkResponse)
def delete_kiosk(
    kiosk_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> OkResponse:
    kiosk = _get_kiosk_or_404(db, kiosk_id)
    db.delete(kiosk)
    db.commit()
    return OkResponse()


@router.post("/{kiosk_id}/rotate-token", response_model=RotateTokenResponse)
def rotate_token(
    kiosk_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> RotateTokenResponse:
    """Новый токен клиента: secrets.token_urlsafe(32)."""
    kiosk = _get_kiosk_or_404(db, kiosk_id)
    kiosk.api_token = secrets.token_urlsafe(32)
    _commit_or_conflict(db)
    db.refresh(kiosk)
    return RotateTokenResponse(api_token=kiosk.api_token)

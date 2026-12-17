"""CRUD пресетов + duplicate (SPEC/03-API.md, раздел Пресеты).

Чтение — любой аутентифицированный; запись — только admin.
"""
import uuid

from fastapi import APIRouter, HTTPException
from sqlalchemy import select, update

from app.auth import AdminPanelUser, AdminUser, DbSession
from app.models import Kiosk, Preset, Slot
from app.schemas.auth import OkResponse
from app.schemas.preset import (
    PresetCreate,
    PresetDetail,
    PresetOut,
    PresetUpdate,
    SlotOut,
)

router = APIRouter(prefix="/presets", tags=["presets"])


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code, detail={"detail": detail, "code": code}
    )


def _get_preset_or_404(db, preset_id: uuid.UUID) -> Preset:
    preset = db.get(Preset, preset_id)
    if preset is None:
        raise _error(404, "Preset not found", "not_found")
    return preset


def _preset_detail(preset: Preset) -> PresetDetail:
    """PresetDetail из модели: пресет + его слоты."""
    data = PresetOut.model_validate(preset).model_dump()
    data["slots"] = [
        SlotOut.model_validate(slot).model_dump() for slot in preset.slots
    ]
    return PresetDetail.model_validate(data)


@router.get("", response_model=list[PresetOut])
def list_presets(db: DbSession, user: AdminPanelUser) -> list[Preset]:
    return list(db.scalars(select(Preset).order_by(Preset.created_at)).all())


@router.post("", response_model=PresetOut)
def create_preset(
    body: PresetCreate, admin: AdminUser, db: DbSession
) -> Preset:
    preset = Preset(
        name=body.name,
        description=body.description,
        orientation=body.orientation,
        grid=body.grid.model_dump(),
        created_by=admin.id,
    )
    db.add(preset)
    db.commit()
    db.refresh(preset)
    return preset


@router.get("/{preset_id}", response_model=PresetDetail)
def get_preset(
    preset_id: uuid.UUID, user: AdminPanelUser, db: DbSession
) -> PresetDetail:
    preset = _get_preset_or_404(db, preset_id)
    return _preset_detail(preset)


@router.patch("/{preset_id}", response_model=PresetOut)
def update_preset(
    preset_id: uuid.UUID, body: PresetUpdate, admin: AdminUser, db: DbSession
) -> Preset:
    preset = _get_preset_or_404(db, preset_id)
    data = body.model_dump(exclude_unset=True)

    # Явный null для не-NULL-полей — ошибка валидации; иначе setattr
    # записал бы NULL и commit упал с IntegrityError -> 500.
    for field in ("name", "orientation", "grid"):
        if field in data and data[field] is None:
            raise _error(
                422, f"Field '{field}' cannot be null", "validation_error"
            )

    # `slots`: полная замена коллекции (одна транзакция, commit в конце).
    if "slots" in data:
        data.pop("slots")
        # Слоты берём из валидированной модели целиком: `data` получен
        # через model_dump(exclude_unset=True), который рекурсивно
        # вырезает поля вложенных SlotInput со значениями по умолчанию
        # (например, order_idx=0) — обращение к таким полям дало бы
        # KeyError -> 500 на валидном по схеме запросе.
        new_slots = [slot.model_dump() for slot in (body.slots or [])]
        seen = set()
        for item in new_slots:
            # Дедупликация только для grid-слотов (row и col заданы).
            # Free-form слоты (row/col NULL) не конфликтуют: в SQL
            # несколько NULL в UNIQUE-индексе не считаются дублями.
            if item["row"] is not None and item["col"] is not None:
                key = (item["row"], item["col"])
                if key in seen:
                    raise _error(
                        422,
                        f"Duplicate slot ({item['row']}, {item['col']})",
                        "validation_error",
                    )
                seen.add(key)
        # Старые слоты удаляем ПЕРЕД вставкой новых: SQLAlchemy
        # выполняет INSERT раньше DELETE, поэтому вставка слота с
        # теми же (preset_id, row, col), что уже есть, падала с
        # UNIQUE-конфликтом (любое сохранение пресета с существующими
        # слотами из admin UI -> 500).
        preset.slots = []
        db.flush()
        preset.slots = [
            Slot(
                row=item["row"],
                col=item["col"],
                x=item["x"],
                y=item["y"],
                width=item["width"],
                height=item["height"],
                z_index=item["z_index"],
                type=item["type"],
                content=item["content"],
                order_idx=item["order_idx"],
            )
            for item in new_slots
        ]

    if "grid" in data and data["grid"] is not None:
        data["grid"] = body.grid.model_dump()
    for field, value in data.items():
        setattr(preset, field, value)
    db.commit()
    db.refresh(preset)
    return preset


@router.delete("/{preset_id}", response_model=OkResponse)
def delete_preset(
    preset_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> OkResponse:
    preset = _get_preset_or_404(db, preset_id)
    # Снимаем назначение с киосков, иначе FK-конфликт.
    db.execute(
        update(Kiosk)
        .where(Kiosk.preset_id == preset.id)
        .values(preset_id=None)
    )
    db.delete(preset)  # слоты удаляются каскадно (relationship)
    db.commit()
    return OkResponse()


@router.post("/{preset_id}/duplicate", response_model=PresetDetail)
def duplicate_preset(
    preset_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> PresetDetail:
    """Копия пресета со слотами."""
    source = _get_preset_or_404(db, preset_id)
    copy = Preset(
        id=uuid.uuid4(),
        # Имя колонки presets.name — String(128): обрезаем источник,
        # чтобы копия не превысила лимит (на PostgreSQL иначе 500).
        name=f"{source.name[:121]} (copy)",
        description=source.description,
        orientation=source.orientation,
        grid=dict(source.grid),
        is_template=source.is_template,
        created_by=admin.id,
    )
    db.add(copy)
    _copy_slots(db, source, copy)
    db.commit()
    db.refresh(copy)
    return _preset_detail(copy)


def _copy_slots(db, source: Preset, copy: Preset) -> None:
    """Копирует слоты источника (включая free-form-геометрию) в копию."""
    for slot in source.slots:
        db.add(
            Slot(
                id=uuid.uuid4(),
                preset_id=copy.id,
                row=slot.row,
                col=slot.col,
                x=slot.x,
                y=slot.y,
                width=slot.width,
                height=slot.height,
                z_index=slot.z_index,
                type=slot.type,
                content=dict(slot.content or {}),
                order_idx=slot.order_idx,
            )
        )


@router.post("/{preset_id}/use-template", response_model=PresetDetail)
def use_template(
    preset_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> PresetDetail:
    """«Создать из шаблона» (FEATURE-interactive-screens.md §2).

    Новый РАБОЧИЙ пресет (is_template=false) — копия grid/orientation/
    слотов (с геометрией x/y/w/h/z) источника; имя «{имя} (копия)».
    Отличается от /duplicate тем, что снимает is_template.
    404, если пресет не найден.
    """
    source = _get_preset_or_404(db, preset_id)
    copy = Preset(
        id=uuid.uuid4(),
        # Имя колонки presets.name — String(128): обрезаем источник,
        # чтобы копия не превысила лимит (на PostgreSQL иначе 500).
        name=f"{source.name[:121]} (копия)",
        description=source.description,
        orientation=source.orientation,
        grid=dict(source.grid),
        is_template=False,
        created_by=admin.id,
    )
    db.add(copy)
    _copy_slots(db, source, copy)
    db.commit()
    db.refresh(copy)
    return _preset_detail(copy)

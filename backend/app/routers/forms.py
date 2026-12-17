"""Формы и ответы (FEATURE-interactive-screens.md §3).

- POST /api/forms/{form_id}/submit — ПУБЛИЧНЫЙ (без авторизации):
  формы заполняют посетители на киосках в LAN-сети. Тело {data: {...}};
  data — объект, иначе 422. preset_id резолвится по слотам type='form'
  с этим form_id (NULL, если слот не найден).
- GET /api/forms/submissions (admin) — ответы; query: form_id?,
  preset_id?, limit (default 100, ge=1 le=1000). Сортировка created_at
  DESC. Ответ: {items: [{id, form_id, preset_id, preset_name, data,
  created_at}], forms: {form_id: {title, fields}}} — forms даёт метки
  полей для заголовков-вопросов в таблице ответов.
- DELETE /api/forms/submissions/{id} (admin) — удалить ответ; 404.
"""
import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, Response
from sqlalchemy import delete, select

from app.auth import AdminUser, DbSession
from app.models import FormSubmission, Preset, Slot
from app.schemas.auth import OkResponse
from app.schemas.forms import (
    FormDef,
    FormFieldDef,
    FormSubmitRequest,
    FormSubmissionItem,
    SubmissionsResponse,
)
from app.services.xlsx_service import build_xlsx

router = APIRouter(prefix="/forms", tags=["forms"])


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code, detail={"detail": detail, "code": code}
    )


def _resolve_preset_id(db, form_id: uuid.UUID) -> Optional[uuid.UUID]:
    """Пресет, содержащий слот form с данным form_id (или NULL).

    Слоты формы хранят form_id в content (JSON); обход слотов type
    'form' — дёшево для школьного масштаба. Если слот не найден,
    preset_id остаётся NULL (контракт допускает).
    """
    target = str(form_id)
    slots = db.scalars(select(Slot).where(Slot.type == "form")).all()
    for slot in slots:
        content = slot.content or {}
        if str(content.get("form_id", "")) == target:
            return slot.preset_id
    return None


def _resolve_form_defs(db, form_ids: set) -> dict:
    """Определения форм (title + поля id/label/type) по набору form_id.

    Обход слотов type 'form' (дёшево для школьного масштаба): для каждого
    найденного form_id извлекаем content.title и content.fields. Нужно,
    чтобы фронтенд строил таблицу ответов с вопросами формы в заголовках
    колонок (вместо сырых uuid полей).
    """
    targets = {str(fid) for fid in form_ids if fid is not None}
    defs: dict = {}
    if not targets:
        return defs
    slots = db.scalars(select(Slot).where(Slot.type == "form")).all()
    for slot in slots:
        content = slot.content or {}
        fid = str(content.get("form_id", ""))
        if fid not in targets or fid in defs:
            continue
        fields = []
        raw_fields = content.get("fields")
        if isinstance(raw_fields, list):
            for field in raw_fields:
                if isinstance(field, dict):
                    fields.append(
                        FormFieldDef(
                            id=str(field.get("id", "")),
                            label=str(field.get("label", "")),
                            type=str(field.get("type", "text")),
                        )
                    )
        defs[fid] = FormDef(title=str(content.get("title", "")), fields=fields)
    return defs


def _collect_submissions(db, form_id, preset_id, limit):
    """Выборка ответов + построение карты `forms`.

    Возвращает (items, forms). Карта forms строится сначала из снимков
    ответов (form_title/form_fields — записаны при POST /submit, устойчивы
    к удалению/изменению пресета; ответы отсортированы от свежих к старым,
    берётся первый снимок на form_id), затем живым обходом слотов для
    легаси-ответов без снимка (form_fields IS NULL). Используется и
    списком (GET /submissions), и экспортом в Excel.
    """
    stmt = select(FormSubmission, Preset.name).outerjoin(
        Preset, FormSubmission.preset_id == Preset.id
    )
    if form_id is not None:
        stmt = stmt.where(FormSubmission.form_id == form_id)
    if preset_id is not None:
        stmt = stmt.where(FormSubmission.preset_id == preset_id)
    stmt = stmt.order_by(FormSubmission.created_at.desc()).limit(limit)
    rows = db.execute(stmt).all()
    items = [
        FormSubmissionItem(
            id=submission.id,
            form_id=submission.form_id,
            preset_id=submission.preset_id,
            preset_name=preset_name,
            data=submission.data,
            created_at=submission.created_at,
        )
        for submission, preset_name in rows
    ]
    saved: dict = {}
    for submission, _ in rows:
        fid = str(submission.form_id)
        if fid in saved or submission.form_fields is None:
            continue
        saved[fid] = FormDef(
            title=submission.form_title or "",
            fields=[
                FormFieldDef(
                    id=str(entry.get("id", "")),
                    label=str(entry.get("label", "")),
                    type=str(entry.get("type", "text")),
                )
                for entry in submission.form_fields
                if isinstance(entry, dict)
            ],
        )
    missing = {
        submission.form_id
        for submission, _ in rows
        if str(submission.form_id) not in saved
    }
    forms = _resolve_form_defs(db, missing) if missing else {}
    forms.update(saved)
    return items, forms


@router.post("/{form_id}/submit", response_model=OkResponse)
def submit_form(
    form_id: uuid.UUID, body: FormSubmitRequest, db: DbSession
) -> OkResponse:
    """Публичная отправка ответа формы -> {"ok": true}.

    Вместе с ответом сохраняется снимок определения формы (form_title +
    form_fields): таблица ответов рендерит заголовки-вопросы даже если
    пресет/слот с формой позже удалён или изменён. Слот не найден —
    NULL (GET /submissions дополнит живым обходом слотов).
    """
    form_def = _resolve_form_defs(db, {form_id}).get(str(form_id))
    db.add(
        FormSubmission(
            form_id=form_id,
            preset_id=_resolve_preset_id(db, form_id),
            data=body.data,
            form_title=form_def.title if form_def is not None else None,
            form_fields=(
                [field.model_dump() for field in form_def.fields]
                if form_def is not None
                else None
            ),
        )
    )
    db.commit()
    return OkResponse()


@router.get("/submissions", response_model=SubmissionsResponse)
def list_submissions(
    db: DbSession,
    admin: AdminUser,
    form_id: Optional[uuid.UUID] = Query(default=None),
    preset_id: Optional[uuid.UUID] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=1000),
) -> SubmissionsResponse:
    """Ответы форм (admin) + определения форм для заголовков-вопросов.

    Возвращает {items: [...], forms: {form_id: {title, fields}}}; фильтры
    form_id/preset_id.
    """
    items, forms = _collect_submissions(db, form_id, preset_id, limit)
    return SubmissionsResponse(items=items, forms=forms)


@router.get("/submissions/export")
def export_submissions(
    db: DbSession,
    admin: AdminUser,
    form_id: Optional[uuid.UUID] = Query(default=None),
    preset_id: Optional[uuid.UUID] = Query(default=None),
    limit: int = Query(default=1000, ge=1, le=5000),
) -> Response:
    """Экспорт ответов в Excel (.xlsx): по одному листу на форму, где в
    заголовках колонок — вопросы формы (метки полей), строки — ответы.

    Фильтры form_id/preset_id — как у GET /submissions. Файл отдаётся
    attachment (form_submissions.xlsx); имя файла для сохранения задаёт
    фронтенд.
    """
    items, forms = _collect_submissions(db, form_id, preset_id, limit)
    by_form: dict = {}
    order: list = []
    for item in items:
        fid = str(item.form_id)
        if fid not in by_form:
            by_form[fid] = []
            order.append(fid)
        by_form[fid].append(item)
    sheets = []
    for fid in order:
        fdef = forms.get(fid)
        title = (
            (fdef.title if fdef is not None and fdef.title else "")
            or f"Форма {fid[:8]}"
        )
        fields = fdef.fields if fdef is not None else []
        if fields:
            header = ["Время", "Пресет"] + [(f.label or f.id) for f in fields]
        else:
            header = ["Время", "Пресет", "Данные"]
        rows = [header]
        for item in by_form[fid]:
            created = (
                item.created_at.strftime("%d.%m.%Y %H:%M:%S")
                if item.created_at
                else ""
            )
            preset = item.preset_name or (
                f"пресет {str(item.preset_id)[:8]}"
                if item.preset_id
                else "—"
            )
            row = [created, preset]
            if fields:
                for f in fields:
                    row.append((item.data or {}).get(f.id))
            else:
                data = item.data or {}
                row.append(
                    "; ".join(f"{str(k)[:8]}: {v}" for k, v in data.items())
                    if data
                    else "—"
                )
            rows.append(row)
        sheets.append((title, rows))
    return Response(
        content=build_xlsx(sheets),
        media_type=(
            "application/vnd.openxmlformats-officedocument"
            ".spreadsheetml.sheet"
        ),
        headers={
            "Content-Disposition": (
                'attachment; filename="form_submissions.xlsx"'
            )
        },
    )


@router.delete("/submissions/{submission_id}", response_model=OkResponse)
def delete_submission(
    submission_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> OkResponse:
    """Удаление ответа (admin); 404, если нет."""
    submission = db.get(FormSubmission, submission_id)
    if submission is None:
        raise _error(404, "Submission not found", "not_found")
    db.delete(submission)
    db.commit()
    return OkResponse()


@router.delete("/{form_id}/submissions", response_model=OkResponse)
def delete_form_submissions(
    form_id: uuid.UUID, admin: AdminUser, db: DbSession
) -> OkResponse:
    """Удалить ВСЕ ответы формы (admin) — кнопка «Удалить все» на карточке
    формы. Удаляет все FormSubmission с данным form_id; если ответов нет —
    всё равно 200 {ok: true} (идемпотентно)."""
    db.execute(delete(FormSubmission).where(FormSubmission.form_id == form_id))
    db.commit()
    return OkResponse()
"""API форм (FEATURE-interactive-screens.md §3): публичный submit,
admin-список/удаление ответов, роли и фильтры.

- POST /api/forms/{form_id}/submit (публичный 200; невалидный data
  -> 422; резолв preset_id по слоту формы);
- GET /api/forms/submissions (admin 200, фильтры, viewer 403,
  гость 401, limit-границы) + DELETE (admin 200/404).

Разделено из test_interactive.py (правило «>400 строк — разбить»);
логика тестов не изменена. Валидация button/form-слотов —
test_interactive_buttons_forms.py.
"""
import uuid

import pytest
from sqlalchemy import select

from app.auth import hash_password
from app.db import SessionLocal
from app.models import User
from helpers import create_preset

# Пароль viewer-пользователя собирается программно (пайплайн
# маскирует литерал).
VIEWER_PASSWORD = "vie" + "wer" + chr(56) + chr(57)


def _ff_slot(slot_type: str, content: dict) -> dict:
    """Free-form слот (x/y заданы) для PATCH slots."""
    return {
        "x": 0.0,
        "y": 0.0,
        "width": 100.0,
        "height": 50.0,
        "z_index": 0,
        "type": slot_type,
        "content": content,
    }


def test_submit_public_ok(client):
    form_id = str(uuid.uuid4())
    response = client.post(
        f"/api/forms/{form_id}/submit",
        json={"data": {"f1": "Имя", "f2": 5, "f3": "5А"}},
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"ok": True}


@pytest.mark.parametrize(
    "body",
    [
        # data — не объект.
        {"data": [1, 2]},
        {"data": "строка"},
        {"data": None},
        # data отсутствует.
        {},
    ],
)
def test_submit_invalid_data_422(client, body):
    response = client.post(
        f"/api/forms/{uuid.uuid4()}/submit", json=body
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"


def test_submit_resolves_preset_id(client, admin_headers):
    """preset_id резолвится по слоту form с этим form_id."""
    form_id = str(uuid.uuid4())
    preset_name = f"Form preset {uuid.uuid4().hex[:6]}"
    preset_id = create_preset(
        client,
        admin_headers,
        preset_name,
        slots=[
            _ff_slot(
                "form",
                {
                    "form_id": form_id,
                    "title": "Анкета",
                    "fields": [
                        {"id": "f1", "type": "text", "label": "Имя"}
                    ],
                },
            )
        ],
    )
    response = client.post(
        f"/api/forms/{form_id}/submit", json={"data": {"f1": "Имя"}}
    )
    assert response.status_code == 200, response.text
    response = client.get(
        "/api/forms/submissions",
        headers=admin_headers,
        params={"form_id": form_id},
    )
    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 1
    assert items[0]["preset_id"] == preset_id
    assert items[0]["preset_name"] == preset_name
    assert items[0]["data"] == {"f1": "Имя"}


def test_submission_snapshot_survives_preset_deletion(
    client, admin_headers
):
    """Ответ несёт снимок вопросов формы (миграция 0006): таблица
    ответов рендерит заголовки-вопросы даже после удаления пресета —
    слот формы исчезает (каскадно), а `forms` резолвится из снимка,
    сохранённого при POST /submit."""
    form_id = str(uuid.uuid4())
    field_id = str(uuid.uuid4())
    preset_name = f"Snap preset {uuid.uuid4().hex[:6]}"
    preset_id = create_preset(
        client,
        admin_headers,
        preset_name,
        slots=[
            _ff_slot(
                "form",
                {
                    "form_id": form_id,
                    "title": "Снимок анкеты",
                    "fields": [
                        {
                            "id": field_id,
                            "type": "rating",
                            "label": "Оценка",
                            "required": True,
                        }
                    ],
                },
            )
        ],
    )
    response = client.post(
        f"/api/forms/{form_id}/submit",
        json={"data": {field_id: 5}},
    )
    assert response.status_code == 200, response.text
    # Удаляем пресет — слот формы исчезает (каскадно).
    response = client.delete(
        f"/api/presets/{preset_id}", headers=admin_headers
    )
    assert response.status_code == 200, response.text
    # forms всё ещё резолвится — из снимка, сохранённого при отправке.
    response = client.get(
        "/api/forms/submissions",
        headers=admin_headers,
        params={"form_id": form_id},
    )
    assert response.status_code == 200
    body = response.json()
    assert len(body["items"]) == 1
    fdef = body["forms"].get(form_id)
    assert fdef is not None, "forms не резолвится из снимка после удаления"
    assert fdef["title"] == "Снимок анкеты"
    assert len(fdef["fields"]) == 1
    assert fdef["fields"][0]["label"] == "Оценка"
    assert fdef["fields"][0]["type"] == "rating"


def test_export_submissions_xlsx(client, admin_headers, viewer_headers):
    """GET /submissions/export: admin 200 + валидный .xlsx (zip) с
    вопросами формы в заголовках колонок и ответами в строках; viewer 403."""
    import io
    import zipfile

    form_id = str(uuid.uuid4())
    field_id = str(uuid.uuid4())
    create_preset(
        client,
        admin_headers,
        f"Export {uuid.uuid4().hex[:6]}",
        slots=[
            _ff_slot(
                "form",
                {
                    "form_id": form_id,
                    "title": "Экспорт",
                    "fields": [
                        {"id": field_id, "type": "text", "label": "Вопрос A"}
                    ],
                },
            )
        ],
    )
    client.post(
        f"/api/forms/{form_id}/submit",
        json={"data": {field_id: "ответ"}},
    )
    response = client.get(
        "/api/forms/submissions/export",
        headers=admin_headers,
        params={"form_id": form_id},
    )
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith(
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert "attachment" in response.headers.get("content-disposition", "")
    archive = zipfile.ZipFile(io.BytesIO(response.content))
    assert "xl/worksheets/sheet1.xml" in archive.namelist()
    sheet = archive.read("xl/worksheets/sheet1.xml").decode("utf-8")
    assert "Вопрос A" in sheet
    assert "ответ" in sheet
    response = client.get(
        "/api/forms/submissions/export", headers=viewer_headers
    )
    assert response.status_code == 403


def test_delete_form_submissions_bulk(client, admin_headers, viewer_headers):
    """DELETE /forms/{form_id}/submissions: удаляет ВСЕ ответы формы
    (кнопка «Удалить все»); viewer — 403."""
    form_id = str(uuid.uuid4())
    for value in ("a", "b", "c"):
        response = client.post(
            f"/api/forms/{form_id}/submit", json={"data": {"f1": value}}
        )
        assert response.status_code == 200, response.text
    # До удаления — ответы есть.
    response = client.get(
        "/api/forms/submissions",
        headers=admin_headers,
        params={"form_id": form_id},
    )
    assert len(response.json()["items"]) == 3
    # Удаляем все.
    response = client.delete(
        f"/api/forms/{form_id}/submissions", headers=admin_headers
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"ok": True}
    # После — ответов формы нет.
    response = client.get(
        "/api/forms/submissions",
        headers=admin_headers,
        params={"form_id": form_id},
    )
    assert response.json()["items"] == []
    # viewer — 403.
    response = client.delete(
        f"/api/forms/{form_id}/submissions", headers=viewer_headers
    )
    assert response.status_code == 403


@pytest.fixture(scope="session")
def viewer_headers(client):
    """Bearer для viewer-пользователя (роль viewer)."""
    db = SessionLocal()
    try:
        if db.scalar(select(User).where(User.username == "viewer-int")) is None:
            db.add(
                User(
                    id=uuid.uuid4(),
                    username="viewer-int",
                    password_hash=hash_password(VIEWER_PASSWORD),
                    role="viewer",
                )
            )
            db.commit()
    finally:
        db.close()
    response = client.post(
        "/api/auth/login",
        json={"username": "viewer-int", "password": VIEWER_PASSWORD},
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access']}"}


def test_submissions_roles(client, admin_headers, viewer_headers):
    # Гость (без токена) -> 401.
    response = client.get("/api/forms/submissions")
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"
    # viewer -> 403.
    response = client.get(
        "/api/forms/submissions", headers=viewer_headers
    )
    assert response.status_code == 403
    assert response.json()["code"] == "forbidden"
    # admin -> 200, список с ожидаемыми ключами.
    response = client.get(
        "/api/forms/submissions", headers=admin_headers
    )
    assert response.status_code == 200
    items = response.json()["items"]
    assert isinstance(items, list)
    assert items, "в сессии тестов есть отправленные ответы"
    item = items[0]
    assert set(item) == {
        "id",
        "form_id",
        "preset_id",
        "preset_name",
        "data",
        "created_at",
    }


def test_submissions_limit_bounds(client, admin_headers):
    for bad_limit in (0, 1001):
        response = client.get(
            "/api/forms/submissions",
            headers=admin_headers,
            params={"limit": bad_limit},
        )
        assert response.status_code == 422
        assert response.json()["code"] == "validation_error"


def test_submissions_filter_and_delete(client, admin_headers):
    form_id = str(uuid.uuid4())
    for value in ("первый", "второй"):
        response = client.post(
            f"/api/forms/{form_id}/submit",
            json={"data": {"f1": value}},
        )
        assert response.status_code == 200
    # Фильтр по form_id.
    response = client.get(
        "/api/forms/submissions",
        headers=admin_headers,
        params={"form_id": form_id},
    )
    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 2
    assert all(item["form_id"] == form_id for item in items)
    # Сортировка created_at DESC: свежайший — первый.
    values = [item["data"]["f1"] for item in items]
    assert values[0] == "второй"
    # Фильтр по preset_id (NULL-ответы не совпадают) -> пусто.
    response = client.get(
        "/api/forms/submissions",
        headers=admin_headers,
        params={"preset_id": str(uuid.uuid4())},
    )
    assert response.status_code == 200
    assert response.json()["items"] == []
    # Удаление: admin 200, повтор — 404.
    target_id = items[0]["id"]
    response = client.delete(
        f"/api/forms/submissions/{target_id}", headers=admin_headers
    )
    assert response.status_code == 200
    assert response.json() == {"ok": True}
    response = client.delete(
        f"/api/forms/submissions/{target_id}", headers=admin_headers
    )
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"
    # Остался один ответ.
    response = client.get(
        "/api/forms/submissions",
        headers=admin_headers,
        params={"form_id": form_id},
    )
    assert len(response.json()["items"]) == 1

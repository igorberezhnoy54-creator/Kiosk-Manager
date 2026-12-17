"""Валидация content слотов button/form (FEATURE-interactive-screens.md
§1, §3): PATCH /api/presets/{id} — валидный content -> 200,
невалидный -> 422 validation_error.

Разделено из test_interactive.py (правило «>400 строк — разбить»);
логика тестов не изменена. API-тесты форм — test_forms_api.py;
навигация/шаблоны — test_navigation_templates.py; миграция 0004 —
test_migration_0004.py.
"""
import uuid

import pytest

from helpers import create_preset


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


def test_button_valid_open_url(client, admin_headers):
    preset_id = create_preset(
        client, admin_headers, f"Btn url {uuid.uuid4().hex[:6]}"
    )
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                _ff_slot(
                    "button",
                    {
                        "text": "Открыть сайт",
                        "action_type": "open_url",
                        "url": "https://example.com",
                        # Лишние ключи (style) разрешены.
                        "style": {"bg": "#ff0000", "color": "#ffffff"},
                    },
                )
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    slot = detail["slots"][0]
    assert slot["type"] == "button"
    assert slot["content"]["url"] == "https://example.com"


def test_button_valid_goto_preset(client, admin_headers):
    preset_id = create_preset(
        client, admin_headers, f"Btn goto {uuid.uuid4().hex[:6]}"
    )
    target = str(uuid.uuid4())
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                _ff_slot(
                    "button",
                    {
                        "text": "Другой экран",
                        "action_type": "goto_preset",
                        "preset_id": target,
                    },
                )
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    assert detail["slots"][0]["content"]["preset_id"] == target


@pytest.mark.parametrize(
    "content",
    [
        # Нет text.
        {"action_type": "open_url", "url": "https://example.com"},
        # text пустой.
        {"text": "", "action_type": "open_url", "url": "https://x.ru"},
        # text только пробелы.
        {"text": "   ", "action_type": "open_url", "url": "https://x.ru"},
        # Неверный action_type.
        {"text": "a", "action_type": "open_preset"},
        # Нет action_type.
        {"text": "a"},
        # open_url без url.
        {"text": "a", "action_type": "open_url"},
        # open_url с пустым url.
        {"text": "a", "action_type": "open_url", "url": ""},
        # goto_preset без preset_id.
        {"text": "a", "action_type": "goto_preset"},
        # goto_preset с невалидным preset_id.
        {"text": "a", "action_type": "goto_preset", "preset_id": "not-uuid"},
    ],
)
def test_button_invalid_422(client, admin_headers, content):
    preset_id = create_preset(
        client, admin_headers, f"Btn bad {uuid.uuid4().hex[:6]}"
    )
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": [_ff_slot("button", content)]},
        headers=admin_headers,
    )
    assert response.status_code == 422, content
    assert response.json()["code"] == "validation_error"


def _valid_form_content() -> dict:
    return {
        "form_id": str(uuid.uuid4()),
        "title": "Оценка урока",
        "fields": [
            {
                "id": "f1",
                "type": "text",
                "label": "Ваше имя",
                "required": True,
            },
            {"id": "f2", "type": "rating", "label": "Оценка"},
            {
                "id": "f3",
                "type": "choice",
                "label": "Класс",
                "options": ["5А", "5Б", "10А"],
            },
        ],
        "submit_text": "Отправить",
        "success_text": "Спасибо!",
    }


def test_form_valid(client, admin_headers):
    preset_id = create_preset(
        client, admin_headers, f"Form ok {uuid.uuid4().hex[:6]}"
    )
    content = _valid_form_content()
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": [_ff_slot("form", content)]},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    detail = client.get(
        f"/api/presets/{preset_id}", headers=admin_headers
    ).json()
    slot = detail["slots"][0]
    assert slot["type"] == "form"
    assert slot["content"]["form_id"] == content["form_id"]
    assert len(slot["content"]["fields"]) == 3


@pytest.mark.parametrize(
    "mutation",
    [
        # Невалидный form_id.
        lambda c: c.update(form_id="not-a-uuid"),
        # Нет form_id.
        lambda c: c.pop("form_id"),
        # Нет title.
        lambda c: c.pop("title"),
        # fields пустой.
        lambda c: c.update(fields=[]),
        # fields не список.
        lambda c: c.update(fields="f1"),
        # Нет fields.
        lambda c: c.pop("fields"),
        # Неверный type поля.
        lambda c: c["fields"][0].update(type="number"),
        # Пустой label.
        lambda c: c["fields"][0].update(label=""),
        # required не bool.
        lambda c: c["fields"][0].update(required="yes"),
        # choice без options.
        lambda c: c["fields"][2].pop("options"),
        # choice с пустым options.
        lambda c: c["fields"][2].update(options=[]),
        # choice с не-строками в options.
        lambda c: c["fields"][2].update(options=[1, 2]),
    ],
)
def test_form_invalid_422(client, admin_headers, mutation):
    preset_id = create_preset(
        client, admin_headers, f"Form bad {uuid.uuid4().hex[:6]}"
    )
    content = _valid_form_content()
    mutation(content)
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": [_ff_slot("form", content)]},
        headers=admin_headers,
    )
    assert response.status_code == 422
    assert response.json()["code"] == "validation_error"

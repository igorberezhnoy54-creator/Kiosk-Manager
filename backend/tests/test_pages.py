"""Страницы пресетов (FEATURE-pages.md): PATCH pages, клиентский payload,
действие кнопки goto_page.

Обратная совместимость покрыта существующим набором: верхний slots/media
сохраняются (слоты первой страницы + объединение медиа по всем страницам).
"""


def _freeform_text_slot(text: str = "Текст") -> dict:
    return {
        "x": 10,
        "y": 10,
        "width": 30,
        "height": 30,
        "z_index": 0,
        "type": "text",
        "content": {"text": text},
        "order_idx": 0,
    }


def _create_preset(client, admin_headers, name: str = "P") -> str:
    response = client.post(
        "/api/presets",
        json={
            "name": name,
            "orientation": "landscape",
            "grid": {"cols": 1, "rows": 1},
        },
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    return response.json()["id"]


def test_preset_created_with_default_page(client, admin_headers):
    preset_id = _create_preset(client, admin_headers)
    detail = client.get(f"/api/presets/{preset_id}", headers=admin_headers).json()
    assert len(detail["pages"]) == 1
    assert detail["pages"][0]["name"] == "Страница 1"
    assert detail["pages"][0]["duration_sec"] == 0
    assert detail["pages"][0]["position"] == 0


def test_patch_pages_roundtrip(client, admin_headers):
    preset_id = _create_preset(client, admin_headers)
    pages = [
        {
            "name": "Заставка",
            "duration_sec": 15,
            "slots": [_freeform_text_slot("A")],
        },
        {"name": "Меню", "duration_sec": 0, "slots": [_freeform_text_slot("Б")]},
    ]
    response = client.patch(
        f"/api/presets/{preset_id}", json={"pages": pages}, headers=admin_headers
    )
    assert response.status_code == 200, response.text
    detail = client.get(f"/api/presets/{preset_id}", headers=admin_headers).json()
    assert [p["name"] for p in detail["pages"]] == ["Заставка", "Меню"]
    assert [p["duration_sec"] for p in detail["pages"]] == [15, 0]
    assert [p["position"] for p in detail["pages"]] == [0, 1]
    assert detail["pages"][0]["slots"][0]["content"]["text"] == "A"
    # Верхний slots в detail — все слоты пресета (легаси-семантика).
    assert len(detail["slots"]) == 2
    assert {s["content"]["text"] for s in detail["slots"]} == {"A", "Б"}


def test_patch_pages_empty_rejected(client, admin_headers):
    preset_id = _create_preset(client, admin_headers)
    response = client.patch(
        f"/api/presets/{preset_id}", json={"pages": []}, headers=admin_headers
    )
    assert response.status_code == 422


def test_legacy_slots_wrapped_into_page(client, admin_headers):
    preset_id = _create_preset(client, admin_headers)
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={"slots": [_freeform_text_slot("Легаси")]},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    detail = client.get(f"/api/presets/{preset_id}", headers=admin_headers).json()
    assert len(detail["pages"]) == 1
    assert detail["pages"][0]["name"] == "Страница 1"
    assert detail["pages"][0]["slots"][0]["content"]["text"] == "Легаси"


def test_duplicate_copies_pages(client, admin_headers):
    preset_id = _create_preset(client, admin_headers)
    client.patch(
        f"/api/presets/{preset_id}",
        json={
            "pages": [
                {
                    "name": "Один",
                    "duration_sec": 7,
                    "slots": [_freeform_text_slot("1")],
                },
                {"name": "Два", "duration_sec": 0, "slots": []},
            ]
        },
        headers=admin_headers,
    )
    response = client.post(f"/api/presets/{preset_id}/duplicate", headers=admin_headers)
    assert response.status_code == 200, response.text
    copy = response.json()
    assert [p["name"] for p in copy["pages"]] == ["Один", "Два"]
    assert copy["pages"][0]["duration_sec"] == 7
    assert copy["pages"][0]["slots"][0]["content"]["text"] == "1"


def _kiosk_with_preset(client, admin_headers, preset_id: str) -> str:
    """Киоск с назначенным пресетом -> kiosk-токен (X-Kiosk-Token)."""
    client.post(
        "/api/kiosks",
        json={"name": "Pages Kiosk", "type": "android", "serial": "PAGES-1"},
        headers=admin_headers,
    )
    activated = client.post(
        "/api/client/activate", json={"serial": "PAGES-1"}
    )
    assert activated.status_code == 200, activated.text
    kiosk_id = activated.json().get("kiosk_id")
    token = activated.json()["api_token"]
    if kiosk_id is None:
        kiosks = client.get("/api/kiosks", headers=admin_headers).json()
        kiosk_id = next(
            k["id"] for k in kiosks if k.get("serial") == "PAGES-1"
        )
    assigned = client.patch(
        f"/api/kiosks/{kiosk_id}", json={"preset_id": preset_id}, headers=admin_headers
    )
    assert assigned.status_code == 200, assigned.text
    return token


def test_client_payload_includes_pages(client, admin_headers):
    preset_id = _create_preset(client, admin_headers)
    client.patch(
        f"/api/presets/{preset_id}",
        json={
            "pages": [
                {
                    "name": "Первая",
                    "duration_sec": 20,
                    "slots": [_freeform_text_slot("П1")],
                },
                {
                    "name": "Вторая",
                    "duration_sec": 0,
                    "slots": [_freeform_text_slot("П2")],
                },
            ]
        },
        headers=admin_headers,
    )
    token = _kiosk_with_preset(client, admin_headers, preset_id)
    response = client.get(
        "/api/client/preset", headers={"X-Kiosk-Token": token}
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert len(payload["pages"]) == 2
    assert payload["pages"][0]["name"] == "Первая"
    assert payload["pages"][0]["duration_sec"] == 20
    assert payload["pages"][1]["slots"][0]["content"]["text"] == "П2"
    # Обратная совместимость: верхний slots = первая страница.
    assert len(payload["slots"]) == 1
    assert payload["slots"][0]["content"]["text"] == "П1"


def test_button_goto_page_validation(client, admin_headers):
    preset_id = _create_preset(client, admin_headers)

    def _button(page_value) -> dict:
        return {
            "x": 0,
            "y": 0,
            "width": 20,
            "height": 10,
            "z_index": 0,
            "type": "button",
            "content": {
                "text": "Далее",
                "action_type": "goto_page",
                "page": page_value,
            },
            "order_idx": 0,
        }

    # Неверно: page — не 'next' и не целое >= 0.
    bad = client.patch(
        f"/api/presets/{preset_id}",
        json={"pages": [{"name": "B", "duration_sec": 0, "slots": [_button("five")]}]},
        headers=admin_headers,
    )
    assert bad.status_code == 422
    # Верно: 'next' и номер страницы.
    good = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "pages": [
                {
                    "name": "B",
                    "duration_sec": 0,
                    "slots": [_button("next"), _button(1)],
                }
            ]
        },
        headers=admin_headers,
    )
    assert good.status_code == 200, good.text

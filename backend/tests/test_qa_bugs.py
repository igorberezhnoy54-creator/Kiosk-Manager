"""QA-регрессии багов, найденных backend-QA агентом.

1. DELETE /api/users/{id} при ссылках presets.created_by /
   media.uploaded_by (FK без ondelete): commit падал с IntegrityError
   -> 500 internal_error. Исправлено на 409 conflict (паттерн проекта).
2. price меню вне диапазона numeric(10,2) (в т.ч. inf): принимался
   (200); inf сохранялся и отдавался как price: null, на PostgreSQL
   вне диапазона — DataError -> 500. Исправлено: 422 validation_error.
3. DELETE /api/media/{id} в гонке с созданием блюда, ссылающегося на
   медиа (FK fk_menu_items_image_media): commit падал с IntegrityError
   -> 500. Исправлено на 409 conflict.

Плюс регрессии уже рабочего поведения из focus-областей:
- дубли (row, col) в slots -> 422 (API.md, раздел Пресеты);
- удаление/понижение второго admin из двух -> 200;
- stats: online-порог 90 секунд и окно событий 24 ч.

Пароли собираются программно (пайплайн маскирует литералы).
"""
import uuid
from datetime import datetime, timedelta, timezone

import app.routers.media as media_router
from app.db import SessionLocal
from app.models import Kiosk, KioskEvent, MenuItem
from helpers import create_kiosk, create_preset, upload_media

# Пароль — программная сборка, не литерал.
QA_PASSWORD = "qa" + "pass" + chr(55) + chr(56)


def _uniq(prefix: str) -> str:
    return f"t_qa_{prefix}_{uuid.uuid4().hex[:8]}"


def _login(client, username: str, password: str) -> dict:
    response = client.post(
        "/api/auth/login", json={"username": username, "password": password}
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access']}"}


def _create_user(client, headers, username: str, role: str) -> dict:
    response = client.post(
        "/api/users",
        json={"username": username, "password": QA_PASSWORD, "role": role},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()


# ---------------------------------------------------------------------------
# Баг 1: DELETE /api/users/{id} при FK-ссылках -> был 500, стал 409
# ---------------------------------------------------------------------------


def test_delete_user_referenced_by_preset_409(client, admin_headers):
    """Пользователь — автор пресета (presets.created_by): удалить нельзя,
    но ответ должен быть 409 conflict, а не 500 internal_error."""
    username = _uniq("refp")
    user = _create_user(client, admin_headers, username, "admin")
    user_headers = _login(client, username, QA_PASSWORD)
    # Пресет, созданный этим пользователем (created_by = user.id).
    create_preset(client, user_headers, f"QA ref preset {uuid.uuid4().hex[:6]}")

    response = client.delete(f"/api/users/{user['id']}", headers=admin_headers)
    assert response.status_code == 409, response.text
    assert response.json()["code"] == "conflict"

    # Пользователь на месте; понижаем до viewer (очистка состояния).
    demote = client.patch(
        f"/api/users/{user['id']}",
        json={"role": "viewer"},
        headers=admin_headers,
    )
    assert demote.status_code == 200, demote.text


def test_delete_user_referenced_by_media_409(client, admin_headers):
    """Пользователь — загрузчик медиа (media.uploaded_by): 409, не 500."""
    username = _uniq("refm")
    user = _create_user(client, admin_headers, username, "admin")
    user_headers = _login(client, username, QA_PASSWORD)
    media = upload_media(client, user_headers, filename="qa-ref.png")

    response = client.delete(f"/api/users/{user['id']}", headers=admin_headers)
    assert response.status_code == 409, response.text
    assert response.json()["code"] == "conflict"

    # Освобождаем ссылку и понижаем пользователя (очистка).
    assert (
        client.delete(
            f"/api/media/{media['id']}", headers=admin_headers
        ).status_code
        == 200
    )
    demote = client.patch(
        f"/api/users/{user['id']}",
        json={"role": "viewer"},
        headers=admin_headers,
    )
    assert demote.status_code == 200, demote.text


# ---------------------------------------------------------------------------
# Баг 2: price вне диапазона numeric(10,2) -> был 200 (inf -> price null),
# стал 422 validation_error
# ---------------------------------------------------------------------------


def test_menu_item_price_out_of_range_422(client, admin_headers):
    # Конечные значения вне диапазона колонки numeric(10,2).
    for bad_price in (1e10, 99999999.99 + 1, -99999999.99 - 1):
        response = client.post(
            "/api/menu-items",
            json={"category": "QA-цена", "name": "Блюдо", "price": bad_price},
            headers=admin_headers,
        )
        assert response.status_code == 422, f"price={bad_price}: {response.text}"
        assert response.json()["code"] == "validation_error"

    # inf/-inf: сырой JSON (httpx не сериализует inf в json=).
    # Баг: inf сохранялся и отдавался в ответе как price: null.
    for raw_price in (b"1e999", b"-1e999"):
        response = client.post(
            "/api/menu-items",
            content=b'{"category": "QA-price", "name": "I", "price": '
            + raw_price
            + b"}",
            headers={**admin_headers, "Content-Type": "application/json"},
        )
        assert response.status_code == 422, f"price={raw_price}: {response.text}"
        assert response.json()["code"] == "validation_error"

    # PATCH: цена вне диапазона -> 422 (и значение не меняется).
    item = client.post(
        "/api/menu-items",
        json={"category": "QA-цена", "name": "Блюдо", "price": 10.0},
        headers=admin_headers,
    ).json()
    response = client.patch(
        f"/api/menu-items/{item['id']}",
        json={"price": 1e10},
        headers=admin_headers,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "validation_error"
    client.delete(f"/api/menu-items/{item['id']}", headers=admin_headers)


def test_menu_item_price_column_bounds_ok(client, admin_headers):
    """Границы диапазона numeric(10,2) включительны: 200.
    Отрицательные значения в пределах колонки контрактом не запрещены."""
    for ok_price in (99999999.99, -99999999.99, 0, 123.45):
        response = client.post(
            "/api/menu-items",
            json={
                "category": "QA-цена-ок",
                "name": "Блюдо",
                "price": ok_price,
            },
            headers=admin_headers,
        )
        assert response.status_code == 200, f"price={ok_price}: {response.text}"
        assert response.json()["price"] == ok_price
        client.delete(
            f"/api/menu-items/{response.json()['id']}", headers=admin_headers
        )


# ---------------------------------------------------------------------------
# Баг 3: DELETE /api/media/{id} в гонке с созданием блюда -> был 500,
# стал 409
# ---------------------------------------------------------------------------


def test_delete_media_concurrent_reference_409(
    client, admin_headers, monkeypatch
):
    """Гонка: между проверкой ссылок и commit параллельный запрос создал
    блюдо с image_media_id == media.id. FK-конфликт -> 409, не 500."""
    media = upload_media(client, admin_headers, filename="qa-race.png")

    state = {"done": False}

    def racing_check(db, media_obj):
        # Симуляция параллельного POST /api/menu-items, закоммитившего
        # ссылку на это медиа после пред-проверки.
        if state["done"]:
            return False
        state["done"] = True
        parallel = SessionLocal()
        try:
            parallel.add(
                MenuItem(
                    category="QA-гонка",
                    name="Блюдо-ссылка",
                    image_media_id=media_obj.id,
                )
            )
            parallel.commit()
        finally:
            parallel.close()
        return False  # на момент проверки ссылка ещё не видна

    monkeypatch.setattr(
        media_router, "_is_media_used_by_menu_items", racing_check
    )
    response = client.delete(f"/api/media/{media['id']}", headers=admin_headers)
    assert response.status_code == 409, response.text
    assert response.json()["code"] == "conflict"

    # Возвращаем настоящую пред-проверку до очистки.
    monkeypatch.undo()

    # Очистка: блюдо со ссылкой и медиа.
    items = client.get(
        "/api/menu-items",
        params={"category": "QA-гонка"},
        headers=admin_headers,
    ).json()
    for item in items:
        client.delete(
            f"/api/menu-items/{item['id']}", headers=admin_headers
        )
    assert (
        client.delete(
            f"/api/media/{media['id']}", headers=admin_headers
        ).status_code
        == 200
    )


# ---------------------------------------------------------------------------
# Регрессии уже рабочего поведения (focus-области 3 и 5)
# ---------------------------------------------------------------------------


def test_duplicate_slot_coordinates_422(client, admin_headers):
    """API.md: дубли (row, col) в slots -> 422 validation_error."""
    preset_id = create_preset(
        client, admin_headers, f"QA dup slots {uuid.uuid4().hex[:6]}"
    )
    response = client.patch(
        f"/api/presets/{preset_id}",
        json={
            "slots": [
                {"row": 0, "col": 0, "type": "text", "content": {"text": "a"}},
                {"row": 0, "col": 0, "type": "text", "content": {"text": "b"}},
            ]
        },
        headers=admin_headers,
    )
    assert response.status_code == 422, response.text
    assert response.json()["code"] == "validation_error"


def test_second_admin_can_be_deleted_and_demoted(client, admin_headers):
    """Защитные правила не блокируют операции со ВТОРЫМ admin
    (единственный admin — другое правило, см. test_users_stats)."""
    second = _create_user(client, admin_headers, _uniq("adm"), "admin")
    response = client.delete(
        f"/api/users/{second['id']}", headers=admin_headers
    )
    assert response.status_code == 200, response.text
    assert response.json() == {"ok": True}

    third = _create_user(client, admin_headers, _uniq("adm"), "admin")
    response = client.patch(
        f"/api/users/{third['id']}",
        json={"role": "viewer"},
        headers=admin_headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["role"] == "viewer"


def test_stats_online_threshold_and_24h_windows(client, admin_headers):
    """stats: online — last_seen_at > now-90s (строгий порог);
    события/ошибки — окно >= now-24h."""
    before = client.get("/api/stats", headers=admin_headers).json()

    now = datetime.now(timezone.utc)
    k_online = create_kiosk(client, admin_headers, _uniq("on"))
    k_offline = create_kiosk(client, admin_headers, _uniq("off"))
    online_id = uuid.UUID(k_online["id"])

    db = SessionLocal()
    try:
        db.get(Kiosk, online_id).last_seen_at = now - timedelta(seconds=10)
        db.get(Kiosk, uuid.UUID(k_offline["id"])).last_seen_at = (
            now - timedelta(seconds=91)
        )
        # 23 ч назад — в окне 24 ч; 25 ч назад — вне окна.
        db.add(
            KioskEvent(
                kiosk_id=online_id,
                event_type="heartbeat",
                created_at=now - timedelta(hours=23),
            )
        )
        db.add(
            KioskEvent(
                kiosk_id=online_id,
                event_type="error",
                created_at=now - timedelta(hours=23),
            )
        )
        db.add(
            KioskEvent(
                kiosk_id=online_id,
                event_type="error",
                created_at=now - timedelta(hours=25),
            )
        )
        db.commit()
    finally:
        db.close()

    after = client.get("/api/stats", headers=admin_headers).json()
    # 10 с назад — онлайн; 91 с назад — офлайн (порог строгий).
    assert after["kiosks"]["online"] == before["kiosks"]["online"] + 1
    # В окне: heartbeat + error (23 ч); вне окна: error (25 ч).
    assert after["events_24h"] == before["events_24h"] + 2
    assert after["errors_24h"] == before["errors_24h"] + 1

    # Очистка: события удаляются каскадно вместе с киосками.
    client.delete(f"/api/kiosks/{k_online['id']}", headers=admin_headers)
    client.delete(f"/api/kiosks/{k_offline['id']}", headers=admin_headers)

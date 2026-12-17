"""Тесты фильтров событий (limit, from/to с часовыми поясами, несуществующий
kiosk_id), логики is_online (порог 90 секунд, строгость, timezone) и
наличия смещения UTC во datetime-ответах API.
"""
import uuid
from datetime import datetime, timedelta, timezone

from app.db import SessionLocal
from app.models import Kiosk
from helpers import create_kiosk


def _assert_utc(value):
    """Datetime в ответе API должен нести смещение UTC ('Z' или '+00:00')."""
    assert value.endswith("Z") or value.endswith("+00:00"), value


def _events_kiosk_with_marker(client, admin_headers, serial):
    """Киоск с одним событием tz_marker; возвращает (kiosk_id, now)."""
    kiosk = create_kiosk(
        client, admin_headers, "Events TZ kiosk", serial=serial
    )
    token = client.post(
        "/api/client/activate", json={"kiosk_id": kiosk["id"]}
    ).json()["api_token"]
    client.post(
        "/api/client/events",
        json={"event_type": "tz_marker", "payload": {}},
        headers={"X-Kiosk-Token": token},
    )
    return kiosk["id"], datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Фильтры событий
# ---------------------------------------------------------------------------


def test_events_limit_edges(client, admin_headers):
    for bad_limit in (0, -1, 1001, 100000):
        response = client.get(
            "/api/events",
            params={"limit": bad_limit},
            headers=admin_headers,
        )
        assert response.status_code == 422, bad_limit
        assert response.json()["code"] == "validation_error"

    response = client.get(
        "/api/events", params={"limit": 1}, headers=admin_headers
    )
    assert response.status_code == 200
    assert len(response.json()) <= 1

    response = client.get(
        "/api/events", params={"limit": 1000}, headers=admin_headers
    )
    assert response.status_code == 200


def test_events_unknown_kiosk(client, admin_headers):
    """Несуществующий kiosk_id -> пустой массив, а не ошибка."""
    response = client.get(
        "/api/events",
        params={"kiosk_id": str(uuid.uuid4())},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json() == []


def test_events_from_to_timezone(client, admin_headers):
    """Границы from/to сопоставляются корректно, включая не-UTC смещения."""
    kiosk_id, now = _events_kiosk_with_marker(
        client, admin_headers, "EV-TZ-EDGE-1"
    )
    base = {"kiosk_id": kiosk_id, "event_type": "tz_marker"}

    # from в будущем -> пусто.
    response = client.get(
        "/api/events",
        params={**base, "from": (now + timedelta(minutes=5)).isoformat()},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json() == []

    # from в прошлом (UTC) -> событие есть.
    response = client.get(
        "/api/events",
        params={**base, "from": (now - timedelta(hours=1)).isoformat()},
        headers=admin_headers,
    )
    assert len(response.json()) == 1

    # Тот же момент с offset +05:00 — тоже находится (нормализация в UTC;
    # без нормализации wall-clock сдвигал бы выборку на 5 часов).
    tz_plus5 = timezone(timedelta(hours=5))
    past_plus5 = (now - timedelta(hours=1)).astimezone(tz_plus5).isoformat()
    response = client.get(
        "/api/events",
        params={**base, "from": past_plus5},
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert len(response.json()) == 1

    # to в прошлом -> пусто.
    response = client.get(
        "/api/events",
        params={**base, "to": (now - timedelta(hours=1)).isoformat()},
        headers=admin_headers,
    )
    assert response.json() == []

    # to в будущем -> событие есть.
    response = client.get(
        "/api/events",
        params={**base, "to": (now + timedelta(minutes=5)).isoformat()},
        headers=admin_headers,
    )
    assert len(response.json()) == 1


def test_events_from_after_to(client, admin_headers):
    """from > to -> пустой массив (не 500)."""
    kiosk_id, now = _events_kiosk_with_marker(
        client, admin_headers, "EV-FROMTO-EDGE-1"
    )
    response = client.get(
        "/api/events",
        params={
            "kiosk_id": kiosk_id,
            "from": now.isoformat(),
            "to": (now - timedelta(hours=1)).isoformat(),
        },
        headers=admin_headers,
    )
    assert response.status_code == 200
    assert response.json() == []


# ---------------------------------------------------------------------------
# is_online: порог 90 секунд, timezone
# ---------------------------------------------------------------------------


def test_is_online_threshold_and_filter(client, admin_headers):
    kiosk = create_kiosk(
        client, admin_headers, "Online edge", serial="ONLINE-EDGE-1"
    )
    kiosk_id = kiosk["id"]
    db = SessionLocal()
    try:
        now = datetime.now(timezone.utc)
        record = db.get(Kiosk, uuid.UUID(kiosk_id))

        # 89 секунд назад -> онлайн.
        record.last_seen_at = now - timedelta(seconds=89)
        db.commit()
        response = client.get(
            f"/api/kiosks/{kiosk_id}", headers=admin_headers
        )
        assert response.json()["is_online"] is True

        # 91 секунда назад -> офлайн.
        record.last_seen_at = now - timedelta(seconds=91)
        db.commit()
        response = client.get(
            f"/api/kiosks/{kiosk_id}", headers=admin_headers
        )
        assert response.json()["is_online"] is False

        # Ровно 90 секунд -> офлайн (условие строгое: last_seen > now-90).
        record.last_seen_at = now - timedelta(seconds=90)
        db.commit()
        response = client.get(
            f"/api/kiosks/{kiosk_id}", headers=admin_headers
        )
        assert response.json()["is_online"] is False

        # Фильтр online=true/false.
        record.last_seen_at = now - timedelta(seconds=10)
        db.commit()
        response = client.get(
            "/api/kiosks", params={"online": "true"}, headers=admin_headers
        )
        assert kiosk_id in {item["id"] for item in response.json()}
        response = client.get(
            "/api/kiosks", params={"online": "false"}, headers=admin_headers
        )
        assert kiosk_id not in {item["id"] for item in response.json()}

        # last_seen_at = None -> офлайн.
        record.last_seen_at = None
        db.commit()
        response = client.get(
            f"/api/kiosks/{kiosk_id}", headers=admin_headers
        )
        assert response.json()["is_online"] is False
    finally:
        db.close()


# ---------------------------------------------------------------------------
# Таймзоны в ответах API (timestamptz по DATA_MODEL)
# ---------------------------------------------------------------------------


def test_timestamps_are_utc_aware(client, admin_headers):
    """Все datetime в ответах несут смещение UTC (иначе клиент трактует
    их как локальное время)."""
    kiosk = create_kiosk(
        client, admin_headers, "TZ aware kiosk", serial="TZ-AWARE-EDGE-1"
    )
    body = client.get(
        f"/api/kiosks/{kiosk['id']}", headers=admin_headers
    ).json()
    _assert_utc(body["created_at"])

    token = client.post(
        "/api/client/activate", json={"kiosk_id": kiosk["id"]}
    ).json()["api_token"]
    client.post(
        "/api/client/heartbeat", json={}, headers={"X-Kiosk-Token": token}
    )
    body = client.get(
        f"/api/kiosks/{kiosk['id']}", headers=admin_headers
    ).json()
    _assert_utc(body["last_seen_at"])

    events = client.get(
        "/api/events",
        params={"kiosk_id": kiosk["id"]},
        headers=admin_headers,
    ).json()
    assert events
    _assert_utc(events[0]["created_at"])

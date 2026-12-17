"""Безопасность медиа: расширение выводится из MIME, а не из имени файла.

Регресс на stored-XSS: файл с именем x.html/x.svg и MIME image/png должен
сохраняться с безопасным расширением из MIME (.png), а не как .html/.svg.
image/svg+xml и неизвестные подтипы отклоняются 415.

Демо-пароль собирается программно (пайплайн маскирует литерал).
"""
from pathlib import Path

import pytest

from app.config import settings


def _upload(client, headers, filename, content, mime):
    """Загрузка без assertion на статус (для проверки и 4xx)."""
    return client.post(
        "/api/media",
        files={"file": (filename, content, mime)},
        headers=headers,
    )


PNG = b"\x89PNG-fake-data"
MP4 = b"\x00\x00\x00 ftypmp42fake"


def test_svg_upload_rejected(client, admin_headers):
    """image/svg+xml (исполняет скрипты) -> 415."""
    response = _upload(client, admin_headers, "icon.svg", b"<svg/>", "image/svg+xml")
    assert response.status_code == 415, response.text
    assert response.json()["code"] == "unsupported_media_type"


def test_svg_subtype_variant_rejected(client, admin_headers):
    """image/svg (без +xml) тоже отклоняется."""
    response = _upload(client, admin_headers, "a.svg", b"<svg/>", "image/svg")
    assert response.status_code == 415, response.text


def test_html_filename_with_png_mime_saved_as_png(client, admin_headers):
    """Ключевой регресс XSS: x.html + MIME image/png -> файл .png, не .html."""
    response = _upload(client, admin_headers, "payload.html", PNG, "image/png")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["filename"].endswith(".png"), body["filename"]
    assert body["url"].endswith(".png"), body["url"]
    assert not body["filename"].endswith(".html")
    # Файл на диске имеет безопасное расширение.
    on_disk = Path(settings.MEDIA_ROOT) / body["filename"]
    assert on_disk.suffix == ".png"
    assert on_disk.exists()
    # уборка
    client.delete(f"/api/media/{body['id']}", headers=admin_headers)


def test_dangerous_extension_ignored_for_png(client, admin_headers):
    """Имя x.svg с MIME image/png игнорируется -> .png."""
    response = _upload(client, admin_headers, "evil.svg", PNG, "image/png")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["filename"].endswith(".png")
    assert not body["filename"].endswith(".svg")
    client.delete(f"/api/media/{body['id']}", headers=admin_headers)


def test_valid_png_extension(client, admin_headers):
    response = _upload(client, admin_headers, "photo.png", PNG, "image/png")
    assert response.status_code == 200, response.text
    assert response.json()["filename"].endswith(".png")
    client.delete(f"/api/media/{response.json()['id']}", headers=admin_headers)


def test_video_mp4_extension(client, admin_headers):
    response = _upload(client, admin_headers, "clip.mp4", MP4, "video/mp4")
    assert response.status_code == 200, response.text
    assert response.json()["filename"].endswith(".mp4")
    client.delete(f"/api/media/{response.json()['id']}", headers=admin_headers)


def test_quicktime_maps_to_mov(client, admin_headers):
    """video/quicktime -> .mov (карта подтип->расширение)."""
    response = _upload(
        client, admin_headers, "clip.mov", b"fakemovdata", "video/quicktime"
    )
    assert response.status_code == 200, response.text
    assert response.json()["filename"].endswith(".mov")
    client.delete(f"/api/media/{response.json()['id']}", headers=admin_headers)


def test_unknown_image_subtype_rejected(client, admin_headers):
    """Неизвестный подтип image/* вне whitelist -> 415."""
    response = _upload(
        client, admin_headers, "x.dat", b"data", "image/x-unknown-format"
    )
    assert response.status_code == 415, response.text
    assert response.json()["code"] == "unsupported_media_type"


def test_non_media_mime_rejected(client, admin_headers):
    """text/html и вообще не image/*/video* -> 415 (префиксная проверка)."""
    response = _upload(
        client, admin_headers, "page.html", b"<html/>", "text/html"
    )
    assert response.status_code == 415, response.text

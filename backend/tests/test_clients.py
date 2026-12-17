"""API скачивания клиентских приложений (admin): список + скачивание.

GET /api/clients — список из clients/dist/manifest.json (размер считается
с диска); GET /api/clients/download/{filename} — файл из clients/dist/.
Роли: admin — 200; гость — 401 (viewer → 403 тем же AdminUser, что и у
прочих admin-эндпоинтов, см. test_forms_api). Артефакты собираются в
clients/dist/ (REDOS tarball + Win/Android source zip).
"""


def test_clients_list_admin(client, admin_headers):
    response = client.get("/api/clients", headers=admin_headers)
    assert response.status_code == 200, response.text
    data = response.json()
    assert isinstance(data["clients"], list)
    assert len(data["clients"]) >= 1
    platforms = {c["platform"] for c in data["clients"]}
    assert "redos" in platforms
    for c in data["clients"]:
        assert {
            "platform",
            "label",
            "version",
            "filename",
            "kind",
            "size",
            "notes",
        } <= set(c)
        assert c["size"] > 0
        assert c["kind"] in ("installer", "source")


def test_clients_download_admin(client, admin_headers):
    listing = client.get("/api/clients", headers=admin_headers).json()
    first = listing["clients"][0]
    response = client.get(
        f"/api/clients/download/{first['filename']}", headers=admin_headers
    )
    assert response.status_code == 200, response.text
    assert response.headers["content-type"] == "application/octet-stream"
    assert "attachment" in response.headers.get("content-disposition", "")
    assert len(response.content) > 0


def test_clients_guest_401(client):
    response = client.get("/api/clients")
    assert response.status_code == 401
    assert response.json()["code"] == "invalid_credentials"


def test_clients_download_not_found(client, admin_headers):
    response = client.get(
        "/api/clients/download/definitely-missing-xyz-999.zip",
        headers=admin_headers,
    )
    assert response.status_code == 404
    assert response.json()["code"] == "not_found"


def test_clients_download_traversal_rejected(client, admin_headers):
    # Path traversal не должен отдавать файлы вне clients/dist/.
    response = client.get(
        "/api/clients/download/..%2F..%2Fetc%2Fpasswd",
        headers=admin_headers,
    )
    assert response.status_code in (400, 404)

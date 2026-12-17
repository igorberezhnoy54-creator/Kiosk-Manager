"""Скачивание клиентских приложений (admin).

- GET /api/clients — список доступных загрузок. Читает манифест
  clients/dist/manifest.json; размер каждого файла считается с диска;
  записи без файла на диске (не собранный артефакт) пропускаются.
- GET /api/clients/download/{filename} — скачать файл из clients/dist/
  (admin). Защита от path traversal (только имя файла).
"""
import json
from pathlib import Path
from typing import List

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.auth import AdminUser
from app.schemas.clients import ClientDownload, ClientListResponse

router = APIRouter(prefix="/clients", tags=["clients"])

# clients/dist — каталог артефактов рядом с backend/. Пути от этого файла:
# parents[0]=routers, [1]=app, [2]=backend, [3]=kiosk. clients/dist = [3].
_DIST_DIR = Path(__file__).resolve().parents[3] / "clients" / "dist"
_MANIFEST = _DIST_DIR / "manifest.json"


def _error(status_code: int, detail: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"detail": detail, "code": code},
    )


def _safe_filename(filename: str) -> str:
    """Только имя файла: без разделителей и .. (защита от path traversal)."""
    if (
        not filename
        or "/" in filename
        or "\\" in filename
        or ".." in filename
        or filename.startswith(".")
    ):
        raise _error(400, "Invalid filename", "validation_error")
    return filename


@router.get("", response_model=ClientListResponse)
def list_clients(admin: AdminUser) -> ClientListResponse:
    """Список клиентских приложений для скачивания (admin)."""
    if not _MANIFEST.is_file():
        return ClientListResponse(clients=[])
    try:
        data = json.loads(_MANIFEST.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return ClientListResponse(clients=[])
    clients: List[ClientDownload] = []
    for entry in data.get("clients", []):
        filename = str(entry.get("filename", ""))
        path = _DIST_DIR / filename
        if not path.is_file():
            continue  # артефакт не собран — пропускаем запись
        clients.append(
            ClientDownload(
                platform=str(entry.get("platform", "")),
                label=str(entry.get("label", "")),
                version=str(entry.get("version", "")),
                filename=filename,
                kind=str(entry.get("kind", "source")),
                size=path.stat().st_size,
                notes=str(entry.get("notes", "")),
            )
        )
    return ClientListResponse(clients=clients)


@router.get("/download/{filename}")
def download_client(filename: str, admin: AdminUser) -> FileResponse:
    """Скачать файл клиентского приложения из clients/dist/ (admin)."""
    safe = _safe_filename(filename)
    path = _DIST_DIR / safe
    if not path.is_file():
        raise _error(404, "File not found", "not_found")
    return FileResponse(
        path, filename=safe, media_type="application/octet-stream"
    )

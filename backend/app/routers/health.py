"""GET /api/health — проверка живости (публичный)."""
from fastapi import APIRouter

APP_VERSION = "0.1.0"

router = APIRouter(tags=["health"])


@router.get("/health")
def health() -> dict:
    return {"status": "ok", "version": APP_VERSION}

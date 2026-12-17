"""Pydantic v2 схемы проекта.

Роутеры импортируют схемы напрямую из модулей
(app.schemas.auth, app.schemas.kiosk, ...); здесь — реэкспорт.
"""
from app.schemas.auth import (
    AccessToken,
    LoginRequest,
    OkResponse,
    PasswordChangeRequest,
    RefreshRequest,
    TokenPair,
    UserOut,
)
from app.schemas.kiosk import (
    KioskCreate,
    KioskOut,
    KioskUpdate,
    RotateTokenResponse,
)
from app.schemas.preset import (
    Grid,
    PresetCreate,
    PresetDetail,
    PresetOut,
    PresetUpdate,
    SlotOut,
)
from app.schemas.media import MediaOut
from app.schemas.menu import (
    MenuItemCreate,
    MenuItemOut,
    MenuItemUpdate,
)
from app.schemas.client import (
    ActivateRequest,
    ActivateResponse,
    ClientEventRequest,
    ClientMedia,
    ClientPresetInfo,
    ClientPresetPayload,
    ClientSlot,
    HeartbeatRequest,
)
from app.schemas.forms import FormSubmitRequest, FormSubmissionItem

__all__ = [
    "AccessToken",
    "LoginRequest",
    "OkResponse",
    "PasswordChangeRequest",
    "RefreshRequest",
    "TokenPair",
    "UserOut",
    "KioskCreate",
    "KioskOut",
    "KioskUpdate",
    "RotateTokenResponse",
    "Grid",
    "PresetCreate",
    "PresetDetail",
    "PresetOut",
    "PresetUpdate",
    "SlotOut",
    "MediaOut",
    "MenuItemCreate",
    "MenuItemOut",
    "MenuItemUpdate",
    "ActivateRequest",
    "ActivateResponse",
    "ClientEventRequest",
    "ClientMedia",
    "ClientPresetInfo",
    "ClientPresetPayload",
    "ClientSlot",
    "HeartbeatRequest",
    "FormSubmitRequest",
    "FormSubmissionItem",
]

"""Все модели проекта.

Импортируются целиком, чтобы Base.metadata был полной
(используется в alembic и в тестах).
"""
from app.models.users import User
from app.models.kiosks import Kiosk
from app.models.presets import Preset
from app.models.page import Page
from app.models.slots import Slot
from app.models.media import Media
from app.models.events import KioskEvent
from app.models.menu_item import MenuItem
from app.models.form_submission import FormSubmission

__all__ = [
    "User",
    "Kiosk",
    "Preset",
    "Page",
    "Slot",
    "Media",
    "KioskEvent",
    "MenuItem",
    "FormSubmission",
]

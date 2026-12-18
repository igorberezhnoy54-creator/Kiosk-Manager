"""Схемы пресетов и слотов (SPEC/02, SPEC/03)."""
import uuid
from datetime import datetime
from typing import Any, Dict, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, model_validator

Orientation = Literal["landscape", "portrait"]
SlotType = Literal[
    "url",
    "image",
    "video",
    "text",
    "html",
    # Виджеты (FEATURE-widgets-menu.md §1).
    "clock",
    "ticker",
    "countdown",
    "slideshow",
    "menu",
    # Интерактивные элементы (FEATURE-interactive-screens.md §1, §3).
    "button",
    "form",
]

# Обязательный ключ content для каждого типа слота
# (SPEC/02-DATA-MODEL.md: url -> {"url"}, image/video -> {"media_id"},
# text -> {"text"}, html -> {"html"}).
_REQUIRED_CONTENT_KEY: Dict[str, str] = {
    "url": "url",
    "image": "media_id",
    "video": "media_id",
    "text": "text",
    "html": "html",
}
# У виджетов clock и menu обязательных ключей content нет
# (FEATURE-widgets-menu.md §2 — применяются значения по умолчанию).

# Диапазон колонки Integer (z_index, order_idx): SQLAlchemy Generic
# Integer -> INTEGER (4 байта) на PostgreSQL; SQLite INTEGER вмещает
# 64 бита. Значение вне 32-битного диапазона валидно по схеме, но на
# INSERT падает (OverflowError на SQLite / DataError на PostgreSQL) —
# необработанный 500 вместо 422. Границы отклоняются на валидации;
# отрицательные z_index допустимы (стек сверху вниз в CSS).
INT_COLUMN_MIN = -(2**31)
INT_COLUMN_MAX = 2**31 - 1

# Типы полей формы (FEATURE-interactive-screens.md §3).
FORM_FIELD_TYPES = ("text", "textarea", "rating", "choice")
# Типы действий кнопки (FEATURE-interactive-screens.md §1; goto_page —
# FEATURE-pages.md §3).
BUTTON_ACTION_TYPES = ("open_url", "goto_preset", "goto_page")


def _is_valid_uuid(value: Any) -> bool:
    """Значение — валидный uuid (строка/UUID; не-строки -> False)."""
    if value is None or isinstance(value, (dict, list)):
        return False
    try:
        uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        return False
    return True


class Grid(BaseModel):
    cols: int = Field(ge=1, le=10)
    rows: int = Field(ge=1, le=10)


class PresetCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    description: Optional[str] = None
    orientation: Orientation
    grid: Grid


class SlotInput(BaseModel):
    """Слот в PATCH /api/presets/{id} (полная замена коллекции).

    Позиционирование (FEATURE-freeform-editor.md §2): слот должен быть
    либо free-form (заданы x/y — width/height опциональны), либо grid
    (заданы row и col). Пустой слот — 422. Дубли (row, col) для
    grid-слотов отсекает роутер; для free-form (row/col NULL) дубли не
    проверяются.

    row, col — grid-координаты (опциональны; NULL у free-form).
    x, y, width, height — проценты 0-100 канваса (NULL у legacy grid).
    z_index — порядок слоя (больше = выше).
    """

    row: Optional[int] = Field(default=None, ge=0, le=9)
    col: Optional[int] = Field(default=None, ge=0, le=9)
    x: Optional[float] = Field(default=None, ge=0, le=100)
    y: Optional[float] = Field(default=None, ge=0, le=100)
    width: Optional[float] = Field(default=None, ge=0, le=100)
    height: Optional[float] = Field(default=None, ge=0, le=100)
    z_index: int = Field(
        default=0, ge=INT_COLUMN_MIN, le=INT_COLUMN_MAX
    )
    type: SlotType
    content: Dict[str, Any]
    order_idx: int = Field(
        default=0, ge=INT_COLUMN_MIN, le=INT_COLUMN_MAX
    )

    @model_validator(mode="after")
    def _validate_positioning(self) -> "SlotInput":
        """Слот: либо free-form (x/y заданы), либо grid (row и col).

        Геометрия приоритетна (FEATURE-freeform-editor.md §1, §3): если
        заданы x/y — слот free-form, и row/col нормализуются в NULL
        (у free-form слотов row/col = NULL по модели данных). Иначе
        устаревшие (row, col) ломали бы UNIQUE(preset_id,row,col) и
        роутер ошибочно дедуплицировал такой слот как grid.
        """
        has_geometry = any(
            value is not None
            for value in (self.x, self.y, self.width, self.height)
        )
        if has_geometry:
            # Free-form: абсолютного позиционирования не хватает без
            # обоих координат.
            if self.x is None or self.y is None:
                raise ValueError(
                    "Free-form slot requires both 'x' and 'y' coordinates"
                )
            # Free-form выигрывает у grid-координат: row/col = NULL.
            self.row = None
            self.col = None
        else:
            if self.row is None or self.col is None:
                raise ValueError(
                    "Slot must be either free-form (set 'x' and 'y') "
                    "or grid (set 'row' and 'col')"
                )
        return self

    @model_validator(mode="after")
    def _validate_content_by_type(self) -> "SlotInput":
        """content должен содержать ключ, обязательный для типа слота.

        Проверяется наличие и скалярный тип обязательного ключа;
        дополнительные ключи (size, align, loop, mute, ...) разрешены,
        пустые строки допустимы (слот можно сохранить незаполненным).

        Виджеты (FEATURE-widgets-menu.md §2):
        - ticker: `texts` — непустой список строк;
        - countdown: `target` — строка (ISO);
        - slideshow: `media_ids` — список строк;
        - clock, menu: обязательных ключей нет.
        """
        if self.type in _REQUIRED_CONTENT_KEY:
            required = _REQUIRED_CONTENT_KEY[self.type]
            if required not in self.content:
                raise ValueError(
                    f"Slot type '{self.type}' requires content key "
                    f"'{required}'"
                )
            if not isinstance(self.content[required], str):
                raise ValueError(
                    f"Content key '{required}' of slot type '{self.type}' "
                    "must be a string"
                )
            if self.type == "video":
                for flag in ("loop", "mute"):
                    if flag in self.content and not isinstance(
                        self.content[flag], bool
                    ):
                        raise ValueError(
                            f"Video content key '{flag}' must be a boolean"
                        )
        elif self.type == "ticker":
            texts = self.content.get("texts")
            if (
                not isinstance(texts, list)
                or not texts
                or not all(isinstance(item, str) for item in texts)
            ):
                raise ValueError(
                    "Slot type 'ticker' requires content key 'texts' "
                    "to be a non-empty list of strings"
                )
        elif self.type == "countdown":
            if "target" not in self.content or not isinstance(
                self.content["target"], str
            ):
                raise ValueError(
                    "Slot type 'countdown' requires content key 'target' "
                    "to be a string"
                )
        elif self.type == "slideshow":
            media_ids = self.content.get("media_ids")
            if not isinstance(media_ids, list) or not all(
                isinstance(item, str) for item in media_ids
            ):
                raise ValueError(
                    "Slot type 'slideshow' requires content key 'media_ids' "
                    "to be a list of strings"
                )
        elif self.type == "button":
            self._validate_button_content()
        elif self.type == "form":
            self._validate_form_content()
        # clock и menu: обязательных ключей нет — валидация не требуется.
        return self

    def _validate_button_content(self) -> None:
        """button (FEATURE-interactive-screens.md §1, FEATURE-pages.md §3).

        text — непустая строка;
        action_type ∈ {open_url, goto_preset, goto_page};
        open_url -> url непустая строка; goto_preset -> preset_id —
        валидный uuid; goto_page -> page: 'next' или номер страницы
        (целое >= 0). Лишние ключи (style и т.п.) разрешены.
        """
        text = self.content.get("text")
        if not isinstance(text, str) or not text.strip():
            raise ValueError(
                "Slot type 'button' requires content key 'text' "
                "to be a non-empty string"
            )
        action_type = self.content.get("action_type")
        if action_type not in BUTTON_ACTION_TYPES:
            raise ValueError(
                "Slot type 'button' requires content key 'action_type' "
                "to be one of: " + ", ".join(BUTTON_ACTION_TYPES)
            )
        if action_type == "open_url":
            url = self.content.get("url")
            if not isinstance(url, str) or not url.strip():
                raise ValueError(
                    "Button with action_type 'open_url' requires content "
                    "key 'url' to be a non-empty string"
                )
        elif action_type == "goto_preset":
            if not _is_valid_uuid(self.content.get("preset_id")):
                raise ValueError(
                    "Button with action_type 'goto_preset' requires "
                    "content key 'preset_id' to be a valid uuid"
                )
        else:  # goto_page (FEATURE-pages.md §3)
            page = self.content.get("page")
            # 'next' — на следующую страницу (с последней — возврат к
            # первой); целое >= 0 — на конкретную страницу по номеру.
            if page == "next":
                pass
            elif not (
                isinstance(page, int)
                and not isinstance(page, bool)
                and page >= 0
            ):
                raise ValueError(
                    "Button with action_type 'goto_page' requires content "
                    "key 'page': 'next' or a page number (integer >= 0)"
                )

    def _validate_form_content(self) -> None:
        """form (FEATURE-interactive-screens.md §3).

        form_id — валидный uuid (генерится фронтом при создании формы);
        title — строка; fields — непустой список; каждое поле:
        type ∈ {text, textarea, rating, choice}, label — непустая строка,
        required — опциональный bool; choice -> options — непустой
        список строк. submit_text/success_text опциональны.
        """
        if not _is_valid_uuid(self.content.get("form_id")):
            raise ValueError(
                "Slot type 'form' requires content key 'form_id' "
                "to be a valid uuid"
            )
        title = self.content.get("title")
        if not isinstance(title, str):
            raise ValueError(
                "Slot type 'form' requires content key 'title' "
                "to be a string"
            )
        fields = self.content.get("fields")
        if not isinstance(fields, list) or not fields:
            raise ValueError(
                "Slot type 'form' requires content key 'fields' "
                "to be a non-empty list"
            )
        for field in fields:
            if not isinstance(field, dict):
                raise ValueError("Form field must be an object")
            field_type = field.get("type")
            if field_type not in FORM_FIELD_TYPES:
                raise ValueError(
                    "Form field 'type' must be one of: "
                    + ", ".join(FORM_FIELD_TYPES)
                )
            label = field.get("label")
            if not isinstance(label, str) or not label.strip():
                raise ValueError(
                    "Form field requires 'label' to be a non-empty string"
                )
            if "required" in field and not isinstance(
                field["required"], bool
            ):
                raise ValueError("Form field 'required' must be a boolean")
            if field_type == "choice":
                options = field.get("options")
                if (
                    not isinstance(options, list)
                    or not options
                    or not all(isinstance(item, str) for item in options)
                ):
                    raise ValueError(
                        "Choice form field requires 'options' to be "
                        "a non-empty list of strings"
                    )


class PageInput(BaseModel):
    """Страница в PATCH /api/presets/{id} (полная замена коллекции).

    FEATURE-pages.md: страница — самостоятельный экран пресета со своими
    слотами и таймером автопереключения (duration_sec, секунды; 0 —
    выключен). Клиенты переключают страницы по таймеру / завершению
    видео / кнопке goto_page, с последней — возврат к первой. Для
    пресета требуется минимум одна страница.
    """

    name: str = Field(min_length=1, max_length=128)
    duration_sec: int = Field(default=0, ge=0, le=86400)
    slots: list[SlotInput] = []


class PresetUpdate(BaseModel):
    """PATCH: применяются только переданные поля.

    `pages` — если поле передано, страницы пресета ПОЛНОСТЬЮ ЗАМЕНЯЮТСЯ
    (вместе со слотами, в одной транзакции); требуется минимум одна
    страница. `slots` (старый формат) оборачивается в единственную
    страницу «Страница 1» (обратная совместимость). Если поля нет —
    не трогаются.
    """

    name: Optional[str] = Field(default=None, min_length=1, max_length=128)
    description: Optional[str] = None
    orientation: Optional[Orientation] = None
    grid: Optional[Grid] = None
    slots: Optional[list[SlotInput]] = None
    pages: Optional[list[PageInput]] = None


class PresetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    description: Optional[str]
    orientation: str
    grid: Grid
    is_template: bool
    created_by: Optional[uuid.UUID]
    created_at: datetime
    updated_at: datetime


class SlotOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    preset_id: uuid.UUID
    # Страница, к которой относится слот (FEATURE-pages.md); NULL — первая.
    page_id: Optional[uuid.UUID] = None
    row: Optional[int]
    col: Optional[int]
    x: Optional[float]
    y: Optional[float]
    width: Optional[float]
    height: Optional[float]
    z_index: int
    type: str
    content: Dict[str, Any]
    order_idx: int


class PageOut(BaseModel):
    """Страница пресета со слотами (GET /api/presets/{id})."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    duration_sec: int
    position: int
    slots: list[SlotOut] = []


class PresetDetail(PresetOut):
    """GET /api/presets/{id}: пресет + страницы (со слотами) + слоты.

    Верхний `slots` сохранён для обратной совместимости (слоты первой
    страницы); `pages` — полная структура (FEATURE-pages.md).
    """

    slots: list[SlotOut] = []
    pages: list[PageOut] = []

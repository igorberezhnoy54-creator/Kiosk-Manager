# 02 — Модель данных

Все таблицы — с `id uuid` первичным ключом. Все `created_at` — timestamptz.

## users

- id — uuid PK
- username — varchar UNIQUE NOT NULL
- password_hash — varchar NOT NULL (bcrypt)
- role — varchar NOT NULL ('admin' | 'viewer' | 'display')
  - `admin` — полный доступ (чтение + запись админки);
  - `viewer` — чтение админки без записи;
  - `display` — только веб-вьюер контента (`/api/display/*`, страница
    `/display`); доступ к админ-эндпоинтам закрыт (403).
- created_at — timestamptz NOT NULL

## kiosks

- id — uuid PK
- name — varchar NOT NULL
- type — varchar NOT NULL ('windows' | 'android')
- serial — varchar UNIQUE NULL (серийный номер устройства)
- api_token — varchar UNIQUE NULL (X-Kiosk-Token, secrets.token_urlsafe(32))
- preset_id — uuid FK → presets NULL (назначенный пресет)
- last_seen_at — timestamptz NULL (обновляется на heartbeat)
- created_at — timestamptz NOT NULL

`is_online = last_seen_at > now() - 90 seconds`.

## presets

- id — uuid PK
- name — varchar NOT NULL
- description — text NULL
- orientation — varchar NOT NULL ('landscape' | 'portrait')
- grid — jsonb NOT NULL ({"cols": N, "rows": N})
- is_template — boolean NOT NULL DEFAULT false
- created_by — uuid FK → users NULL
- created_at — timestamptz NOT NULL
- updated_at — timestamptz NOT NULL

`is_template=true` — пресет-шаблон (docs/FEATURE-interactive-screens.md
§2): не назначается киоску как рабочий; «Создать из шаблона» →
новый рабочий пресет (`is_template=false`) через
`POST /api/presets/{id}/use-template`. Seed создаёт 4 демо-шаблона
(«Шаблон: Меню столовой», «Шаблон: Расписание», «Шаблон: Навигация»,
«Шаблон: Доска объявлений»; `scripts/template_presets.py`, идемпотентно
по name).

## pages

Страницы пресета (FEATURE-pages.md, миграция 0007). Пресет содержит одну
или несколько страниц; слоты принадлежат страницам.

- id — uuid PK
- preset_id — uuid FK → presets NOT NULL (ondelete CASCADE)
- name — varchar(128) NOT NULL
- duration_sec — int NOT NULL (таймер автопереключения, секунды; 0 — выключен)
- position — int NOT NULL (порядок страницы, 0 — первая)
- created_at / updated_at — timestamptz

Миграция 0007 создаёт для каждого существующего пресета страницу
«Страница 1» и привязывает к ней все его слоты. Слоты с page_id = NULL
приложение считает принадлежащими первой странице.

## slots

- id — uuid PK
- preset_id — uuid FK → presets NOT NULL
- page_id — uuid FK → pages NULL (страница слота; NULL — первая страница)
- row — int NULL (0-based; только legacy grid-слоты; для free-form NULL)
- col — int NULL (0-based; только legacy grid-слоты; для free-form NULL)
- type — varchar NOT NULL ('url' | 'image' | 'video' | 'text' | 'html'
  | 'clock' | 'ticker' | 'countdown' | 'slideshow' | 'menu'
  | 'button' | 'form')
- content — jsonb NOT NULL (см. ниже)
- order_idx — int NOT NULL DEFAULT 0
- x — real NULL (левый край, % ширины канваса 0–100; free-form)
- y — real NULL (верхний край, % высоты канваса 0–100; free-form)
- width — real NULL (ширина, % канваса 0–100; free-form)
- height — real NULL (высота, % канваса 0–100; free-form)
- z_index — int NOT NULL DEFAULT 0 (порядок слоя; больше = выше)

**Размещение** (docs/FEATURE-freeform-editor.md): free-form-слот
(заданы x/y/width/height, row/col = NULL) ЛИБО legacy grid-слот
(row/col, x/y = NULL). Слот обязан иметь один из вариантов (ни того,
ни другого → 422). UNIQUE(preset_id, row, col) сохранён: у free-form
row/col = NULL, а несколько NULL в UNIQUE не конфликтуют, поэтому
несколько свободных элементов в пресете допустимы. Миграция 0003.

Содержимое `content` по контентным типам:

- url   → {"url": "https://..."}
- image → {"media_id": "<uuid>"}
- video → {"media_id": "<uuid>", "loop": true, "mute": true}
- text  → {"text": "...", "size": "xl", "align": "center"}
- html  → {"html": "..."}

Содержимое `content` по типам-виджетам (подробности — в
`docs/FEATURE-widgets-menu.md` §1):

- clock     → {"format": "24h"|"12h", "show_seconds": bool, "show_date": bool}
- ticker    → {"texts": ["...", "..."], "speed": number}
- countdown → {"target": "<ISO-8601>", "label": "...", "finished_text": "..."}
- slideshow → {"media_ids": ["<uuid>", ...], "interval_sec": number}
- menu      → {"category": string|null, "show_images": bool, "columns": number}

Валидация (422 при нарушении): ticker.texts — непустой список строк;
countdown.target — строка; slideshow.media_ids — список строк;
clock/menu — без обязательных ключей.

Содержимое `content` по интерактивным типам (подробности — в
`docs/FEATURE-interactive-screens.md` §1, §3):

- button → {"text": "...", "action_type": "open_url" | "goto_preset",
  "url": "https://..." (обязателен, если action_type=open_url),
  "preset_id": "<uuid>" (обязателен, если action_type=goto_preset),
  "style": {"bg", "color", "radius", "font_size"} (опционально)}
- form   → {"form_id": "<uuid>", "title": "...", "fields":
  [{"id", "type": "text" | "textarea" | "rating" | "choice", "label",
  "required" (опц.), "options" (только choice)}], "submit_text"
  (опционально), "success_text" (опционально)}

Валидация button/form (422 `validation_error`): button — text
непустая строка, action_type ∈ {open_url, goto_preset}, open_url → url
непустая строка, goto_preset → preset_id валидный uuid; form — form_id
валидный uuid, title строка, fields непустой массив, каждое поле:
type ∈ {text, textarea, rating, choice}, label непустая строка,
choice → options непустой список строк. Лишние ключи (style и т.п.)
разрешены.

## media

- id — uuid PK
- filename — varchar NOT NULL (имя на диске, uuid.ext)
- original_name — varchar NOT NULL (исходное имя от клиента)
- mime_type — varchar NOT NULL
- size_bytes — bigint NOT NULL
- path — varchar NOT NULL (относительный путь от media root)
- uploaded_by — uuid FK → users NULL
- created_at — timestamptz NOT NULL

Физически файлы лежат в `<media_root>/<filename>`. Отдаются nginx по `/media/<filename>`.

Ограничения: MIME-check (image/*, video/*), максимум 200 MB на файл. Проверка в `services/media_service.py`.

## menu_items

Блюда интерактивного меню столовой (виджет-слот `menu`).
Полное описание — в `docs/FEATURE-widgets-menu.md` §3.

- id — uuid PK
- category — varchar(64) NOT NULL (категория, напр. «Первое», «Напитки»)
- name — varchar(128) NOT NULL
- description — text NULL
- price — numeric(10,2) NOT NULL DEFAULT 0 (рубли)
- is_available — boolean NOT NULL DEFAULT true (в наличии сегодня)
- show_price — boolean NOT NULL DEFAULT true (показывать цену позиции
  на меню-доске; по-позиционное скрытие цены, миграция 0005)
- position — int NOT NULL DEFAULT 0 (порядок внутри категории)
- image_media_id — uuid FK → media(id) NULL (фото блюда)
- created_at — timestamptz NOT NULL
- updated_at — timestamptz NOT NULL

Индекс: `menu_items(category, position)`. Удаление media, на которое
ссылается блюдо, блокируется (409) — аналогично слотам image/video.

## kiosk_events

- id — bigserial PK
- kiosk_id — uuid FK → kiosks NOT NULL
- event_type — varchar NOT NULL ('heartbeat' | 'activate' | 'error' | 'preset_loaded' | ...)
- payload — jsonb NOT NULL DEFAULT '{}'
- created_at — timestamptz NOT NULL

## form_submissions

Ответы форм, заполняемых посетителями на киосках (интерактивный слот
`form`; docs/FEATURE-interactive-screens.md §3). Миграции 0004, 0006.

- id — uuid PK
- form_id — uuid NOT NULL (стабильный id формы из slot
  `content.form_id`; **БЕЗ FK** — слот формы может измениться/быть
  удалённым, ответы сохраняются как история)
- preset_id — uuid FK → presets NULL ON DELETE SET NULL (контекст
  пресета; NULL допустим — публичная отправка может не знать пресет)
- data — jsonb NOT NULL ({field_id: value, ...})
- form_title — varchar(255) NULL (снимок заголовка формы на момент
  отправки; миграция 0006)
- form_fields — jsonb NULL (снимок полей формы [{id, label, type}] на
  момент отправки; миграция 0006). Сохраняются, чтобы таблица ответов
  рендерила заголовки-вопросы даже если пресет/слот формы позже
  изменён или удалён. NULL у легаси-ответов — при выборке дополняется
  живым обходом слотов.
- created_at — timestamptz NOT NULL

Индекс: `form_submissions(form_id, created_at DESC)` — выборка ответов
формы от свежих к старым.

## Индексы

- kiosks(api_token) UNIQUE
- kiosks(serial) UNIQUE
- slots(preset_id, row, col) UNIQUE
- kiosk_events(kiosk_id, created_at DESC)
- form_submissions(form_id, created_at DESC)

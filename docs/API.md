# 03 — API-контракт

Base URL: `/api`. Формат: JSON. Ошибки:

    {"detail": "текст", "code": "машинный_код"}

## Публичные (без авторизации)

### POST /api/auth/login

Запрос: `{"username": "school", "password": "school89"}`

Ответ: `{"access": "<jwt>", "refresh": "<jwt>", "user": {"id": "", "username": "", "role": ""}}`

### POST /api/auth/refresh

Запрос: `{"refresh": "<jwt>"}`

Ответ: `{"access": "<jwt>"}`

### POST /api/auth/password

Заголовок: `Authorization: Bearer <access>` (любая аутентифицированная роль).

Запрос: `{"current_password": "...", "new_password": "..."}`

Ответ: `{"ok": true}`. Меняет пароль текущего пользователя.
Неверный `current_password` → 401 `invalid_credentials`.

### GET /api/health

Ответ: `{"status": "ok", "version": "..."}`

## Админ (заголовок `Authorization: Bearer <access>`)

### Киоски

- GET    /api/kiosks — список, query: search, type, online
- POST   /api/kiosks — {name, type, serial?, preset_id?} → объект
- GET    /api/kiosks/{id}
- PATCH  /api/kiosks/{id} — любое из {name, type, serial, preset_id}
- DELETE /api/kiosks/{id}
- POST   /api/kiosks/{id}/rotate-token → {api_token} (новый токен)

Ответ киоска:

    {"id": "", "name": "", "type": "windows", "serial": "", "api_token": "",
     "preset_id": "", "last_seen_at": "", "is_online": false, "created_at": ""}

### Пресеты

- GET    /api/presets
- POST   /api/presets — {name, description?, orientation, grid}
- GET    /api/presets/{id} — пресет + страницы (со слотами) + слоты
- PATCH  /api/presets/{id} — любое из {name, description, orientation,
  grid, pages, slots}. Поле `pages` (опционально): массив страниц —
  ПОЛНАЯ ЗАМЕНА страниц пресета со слотами в одной транзакции;
  требуется минимум одна страница (FEATURE-pages.md). Страница:
  `{name, duration_sec, slots}`, где duration_sec — таймер
  автопереключения (секунды, 0–86400; 0 — выключен). Поле `slots`
  (старый формат) — слоты оборачиваются в единственную страницу
  «Страница 1» (обратная совместимость). Слот: `{type, content, order_idx, …размещение}`, где
  размещение — либо free-form `{x, y, width, height, z_index}` (проценты
  канваса 0–100; row/col → null), либо legacy grid `{row, col}`. Слот
  обязан иметь один из вариантов (ни того, ни другого → 422); координаты
  вне 0–100 → 422; z_index/order_idx вне диапазона int → 422. Дубли
  `(row, col)` у grid-слотов → 422 `validation_error` (у free-form
  row/col null — не дедуплицируются).
- DELETE /api/presets/{id} — обнуляет `kiosks.preset_id` у
  ссылающихся киосков, слоты удаляются каскадно
- POST   /api/presets/{id}/duplicate → новый пресет со слотами
- POST   /api/presets/{id}/use-template — «Создать из шаблона»
  (docs/FEATURE-interactive-screens.md §2): копия пресета как новый
  **рабочий** пресет (`is_template=false`), имя «{имя} (копия)»,
  grid/orientation/слоты (включая free-form-геометрию) копируются;
  возвращается в формате GET /presets/{id}; 404 `not_found`, если
  пресет не найден. Отличается от `/duplicate` тем, что снимает
  `is_template` и предназначен для шаблонов.

Типы слотов `type` помимо контентных (url/image/video/text/html) и
виджетов (clock/ticker/countdown/slideshow/menu) включают
интерактивные **`button`** и **`form`**. Схема `content` — в
docs/FEATURE-interactive-screens.md (§1 — button: text/action_type/
url/preset_id/style; §3 — form: form_id/title/fields[]/submit_text/
success_text); нарушение валидации → 422 `validation_error`.

### Медиа

- GET    /api/media — список; каждый элемент содержит `url`
  (`/media/<filename>`) наряду с id, filename, original_name,
  mime_type, size_bytes, created_at
- POST   /api/media — multipart `file`, MIME+size-check.
  Расширение файла выводится из **MIME-типа** (server-controlled), а не из
  имени файла клиента (защита от stored-XSS). Допустимы только типы из
  whitelist image/video (png, jpeg, gif, webp, bmp, avif, tiff, heic,
  mp4, m4v, mov, webm, mkv, avi, mpg, ogv, 3gp, flv, wmv); всё прочее —
  включая `image/svg+xml` (SVG исполняет скрипты) — отклоняется
  415 `unsupported_media_type`. Имя файла сохраняется в `original_name`.
- DELETE /api/media/{id} — `409 conflict`, если на медиа ссылаются слоты
  image/video, слоты slideshow (`content.media_ids`) или блюдо меню
  (`menu_items.image_media_id`) — иначе зависший media_id у
  клиентов/вьюера

### События

- GET /api/events — query: kiosk_id, event_type, from, to, limit.
  Ответ — плоский массив `[{id, kiosk_id, event_type, payload,
  created_at}]` (без обёртки).

### Меню столовой (menu-items)

Блюда интерактивного меню (используются слотом-виджетом `menu`).
Чтение — admin/viewer; запись — только admin.

- GET    /api/menu-items — список; query: `category` (опц.). Элемент:
  `{"id","category","name","description","price","is_available",
  "show_price","position","image_media_id","image_url","created_at",
  "updated_at"}`
  (`image_url` — `/media/<filename>` если фото задано, иначе null)
- GET    /api/menu-items/categories — uniq-список категорий (для фильтров)
- POST   /api/menu-items — `{category, name, description?, price,
  is_available?, show_price?, position?, image_media_id?}`; category/name непустые,
  иначе 422; `image_media_id` на несуществующее медиа → 404
- PATCH  /api/menu-items/{id} — любое из полей выше; 404 если нет
- DELETE /api/menu-items/{id} — 404 если нет

### Пользователи (users)

Управление учётками. Все операции — **только роль admin**
(viewer/display получают 403). Пароль хэшируется bcrypt и никогда
не возвращается в ответах.

- GET    /api/users — список: `[{id, username, role, created_at}]`
- POST   /api/users — `{username, password, role}`; username уникален
  (409), password ≥ 6 символов, role ∈ {admin,viewer,display} (422)
- PATCH  /api/users/{id} — `{role?, password?}` (хотя бы одно); 404
  если нет; нельзя понизить роль единственного admin (409)
- DELETE /api/users/{id} — 404 если нет; нельзя удалить себя
  (400) и единственного admin (409)

### Статистика (stats)

Дашборд «Обзор». Доступ — admin+viewer (display → 403).

- GET /api/stats →
  `{"kiosks":{"total","online"},"presets","menu_items","media","users",
  "events_24h","errors_24h","recent_events":[{id,kiosk_id,event_type,
  kiosk_name,created_at}]}`
  (`online` — last_seen_at > now−90s; `recent_events` — последние ≤10,
  kiosk_name null если киоск удалён)

## Формы (forms)

Сбор ответов посетителей через слоты-формы в пресетах
(docs/FEATURE-interactive-screens.md §3). Отправка — **публичная**
(формы заполняют посетители на киосках в LAN-сети); просмотр и
удаление ответов — только **admin**.

### POST /api/forms/{form_id}/submit  (публичный, без авторизации)

Запрос: `{"data": {"<field_id>": value, ...}}` — `data` обязан быть
объектом (список/строка/`null`/отсутствие → 422 `validation_error`).

Ответ: `{"ok": true}`. Ответ сохраняется в `form_submissions`;
`preset_id` резолвится по слоту-форме с этим `form_id` (NULL, если
слот не найден). Rate-limiting — будущая задача (примечание
контракта §3).

### GET /api/forms/submissions  (admin)

Заголовок `Authorization: Bearer <access>`. Только роль **admin**
(viewer/display → 403 `forbidden`). Query: `form_id?`, `preset_id?`,
`limit` (default 100, диапазон 1–1000; вне диапазона → 422).
Сортировка `created_at` DESC. Ответ — `{items, forms}`:
`items` — плоский массив ответов
`{"id", "form_id", "preset_id", "preset_name", "data", "created_at"}`
(`preset_name` — LEFT JOIN по пресету, NULL если пресет удалён/не
задан; `preset_id` может быть NULL); `forms` — map
`{form_id: {"title", "fields": [{"id", "label", "type"}]}}` — определения
форм (заголовок + метки полей). Резолвятся из снимков ответов
(`form_title`/`form_fields`, записываются при отправке, миграция 0006)
и дополняются живым обходом слотов type=`form` для легаси-ответов без
снимка. Нужны фронтенду, чтобы рендерить ответы таблицей с вопросами
формы в заголовках колонок (вместо сырых uuid полей).

### GET /api/forms/submissions/export  (admin)

Экспорт ответов в Excel (.xlsx): по одному листу на форму, в заголовках
колонок — вопросы формы (метки полей), строки — ответы. Query: `form_id?`,
`preset_id?`, `limit` (default 1000, диапазон 1–5000). Ответ — файл
`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`
(Content-Disposition: attachment; filename `form_submissions.xlsx`).
Генерируется на stdlib (zipfile + XML, `app/services/xlsx_service.py`),
без внешних зависимостей. Viewer/display → 403 `forbidden`.

### DELETE /api/forms/submissions/{id}  (admin)

Удаление одного ответа. `{"ok": true}`; 404 `not_found`, если ответа нет.

### DELETE /api/forms/{form_id}/submissions  (admin)

Удалить ВСЕ ответы формы (кнопка «Удалить все» на карточке формы).
`{"ok": true}`; идемпотентно (если ответов нет — всё равно 200).
Viewer/display → 403 `forbidden`.

## Клиентские приложения (clients)

Заголовок `Authorization: Bearer <access>`. Доступ — роль **admin**
(viewer/display → 403 `forbidden`). Отдаёт файлы клиентских приложений из
каталога `clients/dist/` (манифест — `clients/dist/manifest.json`).

### GET /api/clients  (admin)

Список клиентских приложений, доступных для скачивания. Ответ:
`{"clients": [{platform, label, version, filename, kind, size, notes}]}`;
`kind` — `installer` (готовый устанавливаемый пакет, напр. RED OS) или
`source` (исходный код, требует сборки на машине пользователя —
Windows/Android). `size` — размер файла в байтах (считается с диска);
записи об несобранных артефактах пропускаются.

### GET /api/clients/download/{filename}  (admin)

Скачать файл клиентского приложения из `clients/dist/`. Ответ — сам файл
(`application/octet-stream`, `Content-Disposition: attachment`). Защита от
path traversal: допускается только имя файла (без `/`, `\`, `..`, без
ведущей `.`) — 400 `validation_error` при некорректном имени, 404
`not_found`, если файла нет.

## Веб-вьюер контента (Display)

Заголовок `Authorization: Bearer <access>`. Доступ — роли **display**
и **admin**; роль viewer получает 403 `forbidden`. Только чтение.
Предназначены странице `/display` админки (вывод контента пресета в
браузере). Payload пресета идентичен `GET /api/client/preset`.

- GET /api/display/presets — список пресетов для вьюера:
  `[{id, name, orientation, grid, updated_at}]`
- GET /api/display/presets/{id} — `{preset, pages, slots, media}` (тот
  же формат, что и клиентский пресет; `pages` — страницы со слотами и
  таймерами автопереключения (FEATURE-pages.md), верхний `slots` —
  слоты первой страницы (обратная совместимость); медиа — файлы, на
  которые ссылаются image/video-слоты и слоты-слайд-шоу `slideshow`,
  по всем страницам)
- GET /api/display/menu-items — блюда меню для слота-виджета `menu`
  (тот же формат элемента, что и `/api/menu-items`); query: `category`

Слоты пресета теперь могут быть не только контентными (url/image/video/
text/html), но и виджетами: `clock`, `ticker`, `countdown`, `slideshow`,
`menu`. Схема `content` для каждого виджета — в
`docs/FEATURE-widgets-menu.md` (§1). Вьюер `/display` рендерит их
напрямую (часы, бегущая строка, обратный отсчёт, слайд-шоу,
интерактивное меню столовой с категориями и карточками блюд).

Роль `display` не имеет доступа к админ-эндпоинтам (киоски/пресеты/
медиа/события/menu-items — 403) и не может выполнять запись; сменить
может только свой пароль (`POST /api/auth/password`).

## Клиент (заголовок `X-Kiosk-Token: <api_token>`)

### POST /api/client/activate

Запрос: `{"kiosk_id": "", "serial": "", "app_version": "", "platform": "windows|android"}`

Ответ: `{"api_token": "", "preset": { ... }}` — preset в формате ниже.

Поведение: если у киоска `api_token` пуст или `kiosk_id` не задан — генерируется новый токен. Если `kiosk_id` и `serial` не совпадают с записью в БД — 409. Используется при первой активации.

### GET /api/client/preset

Ответ:

```json
{
  "preset": {
    "id": "",
    "name": "",
    "orientation": "landscape",
    "grid": {"cols": 2, "rows": 1},
    "updated_at": ""
  },
  "pages": [
    {
      "id": "",
      "name": "Страница 1",
      "duration_sec": 0,
      "slots": [
        {"row": 0, "col": 0, "type": "url", "content": {"url": ""}}
      ]
    }
  ],
  "slots": [
    {"row": 0, "col": 0, "type": "url", "content": {"url": ""}}
  ],
  "media": [
    {"id": "", "url": "/media/x.jpg", "mime": "image/jpeg"}
  ]
}
```

`pages` — все страницы пресета (FEATURE-pages.md): каждая со своими
слотами и таймером автопереключения `duration_sec` (секунды; 0 —
выключен). Клиенты рендерят активную страницу и переключаются по
таймеру, по завершении видео текущей страницы (videoEnd) и по клику
кнопки `goto_page`; с последней страницы — возврат к первой. Верхние
`slots`/`media` — обратная совместимость (slots = слоты первой
страницы, media = объединение медиа по всем страницам).

### GET /api/client/preset/{preset_id}

Заголовок `X-Kiosk-Token`. Payload `{preset, pages, slots, media}` —
тот же формат, что и `GET /api/client/preset`, но для указанного
пресета.
Используется навигацией кнопок `goto_preset` (клиент переключается на
целевой пресет; docs/FEATURE-interactive-screens.md §1). 404
`not_found`, если пресет не найден.

### POST /api/client/heartbeat

Запрос: `{"app_version": "", "uptime_sec": 0}`

Ответ: `{"ok": true}`. Обновляет `kiosks.last_seen_at`.

### POST /api/client/events

Запрос: `{"event_type": "", "payload": {}}`

Ответ: `{"ok": true}`. Пишет в `kiosk_events`.

### GET /api/client/menu-items

Заголовок `X-Kiosk-Token`. Список блюд `MenuItemOut` для интерактивного
меню (виджет `menu`, docs/FEATURE-widgets-menu.md §1). Аналог
`GET /api/display/menu-items` (тот — для сессии веб-вьюера); здесь данные
выдаются нативным клиентам (Windows/Android), у которых нет сессии
админки. Query `category` — опциональный фильтр по категории.

## Коды ошибок

- 400 — невалидный запрос
- 401 — нет/протух JWT или неверный X-Kiosk-Token
- 403 — не хватает прав (роль)
- 404 — не найдено
- 409 — конфликт (serial / api_token / kiosk_id; удаление медиа, на
  которое ссылаются слоты)
- 413 — файл больше 200 MB
- 415 — MIME не из image/* или video/* (либо тип вне whitelist расширений,
  напр. image/svg+xml)
- 422 — ошибка валидации (Pydantic)
- 500 — внутренняя ошибка (глобальный обработчик, без stack trace)

Поля `code`:

- invalid_credentials (неверная пара логин/пароль, битый/просроченный
  по смыслу JWT или X-Kiosk-Token; для просроченного JWT — token_expired)
- token_expired
- forbidden
- not_found
- conflict
- file_too_large
- unsupported_media_type
- invalid_request (400, запрос не по смыслу списка выше)
- validation_error (422, ошибка валидации Pydantic, включая дубли
  (row, col) в slots)
- internal_error (500, необработанное исключение; текст ошибки для клиента)

## Изменение контракта

Если меняешь контракт — в том же ответе обнови `docs/API.md` и `DECISIONS.md`. Контракт = закон.

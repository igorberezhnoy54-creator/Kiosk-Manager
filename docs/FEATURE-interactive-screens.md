# FEATURE: Интерактивные экраны (кнопки/переходы, шаблоны, формы)

Три взаимосвязанные возможности редактора пресетов. Контракт = закон
для всех агентов. Общие понятия:

- **Экран** = пресет (display/киоск показывает один пресет за раз).
- **Элемент** = слот пресета (x/y/width/height/z_index + type + content).
- Из free-form-редактора (docs/FEATURE-freeform-editor.md): слоты имеют
  x/y/width/height/z_index; рендер absolute-позиционированием.

## 1. Кликаемые элементы (кнопки) + переходы между экранами

### Новый тип слота `button`
content:
    {
      "text": str,                    // надпись кнопки (обязательно)
      "action_type": "open_url" | "goto_preset",   // обязательно
      "url": str,                     // обязательно если action_type=open_url
      "preset_id": uuid | null,       // обязательно если action_type=goto_preset
      "style": {                      // необязательно
        "bg": "#rrggbb", "color": "#rrggbb", "radius": number(px),
        "font_size": number(px)
      }
    }
Валидация (422): button требует text (непустой) + action_type ∈
{open_url, goto_preset}; open_url → url непустой; goto_preset → preset_id
валидный uuid. Лишние ключи разрешены.

### Переходы (navigation)
- Экраны — пресеты. Кнопка `goto_preset` переключает ТЕКУЩИЙ экран на
  целевой пресет (preset_id).
- **Веб-вьюер (/display)**: уже знает список пресетов
  (GET /api/display/presets) и текущий. goto_preset → загрузить и показать
  целевой пресет (GET /api/display/presets/{id}). Кнопка «Назад» (back) —
  опциональная история переходов (стек экранов в сессии вьюера).
- **Клиенты (Windows/Android)**: показывают пресет, назначенный киоску
  (GET /api/client/preset). Для goto_preset нужен способ загрузить
  произвольный пресет по id под X-Kiosk-Token:
  **НОВЫЙ эндпоинт `GET /api/client/preset/{preset_id}`** (kiosk-token) →
  тот же payload {preset, slots, media}, что и /client/preset, но для
  указанного пресета. Клиент переключается на него; кнопка «Назад» —
  стек в сессии.
- `open_url`: веб-вьюер → window.open(url, "_blank"); клиенты → открыть
  внешний браузер (Electron shell.openExternal / Android Intent). Не
  внутри WebView (безопасность).

### Рендер кнопки
- Визуал: кнопка с text + style (фон/цвет/скругление/шрифт). Cursor/отклик
  на тап. На веб-вьюере и планшете — кликабельно/тапабельно.
- В редакторе (превью) кнопка НЕ выполняет действие (только вид), чтобы
  не уводить из редактора; действие — только в рантайме (вьюер/клиент).

## 2. Шаблоны экранов (templates)

- Пресеты с `is_template=true` — шаблоны (поле УЖЕ есть в presets).
- **Seed**: создать несколько шаблонов-демо (идемпотентно по name):
  - «Шаблон: Меню столовой» (portrait 9:16: title + menu-виджет),
  - «Шаблон: Расписание» (landscape: title + text слоты-строки),
  - «Шаблон: Навигация / указатель» (landscape: title + несколько button
    goto_preset/open_url),
  - «Шаблон: Доска объявлений» (landscape: title + ticker + text).
  Шаблоны метятся is_template=true.
- **Использование шаблона** (admin): «Создать из шаблона» → новый рабочий
  пресет (is_template=false), копия grid/orientation/slots шаблона, имя
  «{имя шаблона} (копия)» или свободное; открыть редактор.
  **НОВЫЙ эндпоинт `POST /api/presets/{id}/use-template`** (admin) →
  создаёт копию пресета-шаблона как новый рабочий пресет (is_template=false),
  возвращает его (как GET /presets/{id}). Отличается от /duplicate тем, что
  снимает is_template и предназначен для шаблонов.
- **Галерея шаблонов** (admin): страница/раздел «Шаблоны» — список
  пресетов is_template=true (карточка: имя, orientation, мини-превью),
  кнопка «Создать из шаблона».

## 3. Формы и ввод данных (forms)

### Новый тип слота `form`
content:
    {
      "form_id": uuid,                // СТАБИЛЬНЫЙ id формы (генерится в
                                      // редакторе при создании; сохраняется;
                                      // по нему хранятся ответы)
      "title": str,                   // заголовок формы
      "fields": [                     // массив полей
        {"id": str, "type": "text"|"textarea"|"rating"|"choice",
         "label": str, "required": bool,
         "options": [str] | null}     // только для choice
      ],
      "submit_text": str,             // необяз., по умолчанию «Отправить»
      "success_text": str             // необяз., сообщение после отправки
    }
Валидация (422): form требует title + fields (непустой массив); каждое
поле: type ∈ {text,textarea,rating,choice}, label непустой; choice →
options непустой массив строк; rating → (опц.) max (по умолчанию 5).
form_id — валидный uuid (генерит фронт при добавлении формы).

### Модель данных + миграция 0004
Таблица `form_submissions`:
- id — uuid PK
- form_id — uuid NOT NULL (ссылка на form slot content.form_id; БЕЗ FK —
  слот может измениться, ответы сохраняются как история)
- preset_id — uuid FK → presets NULL (on delete set null; контекст)
- data — jsonb NOT NULL ({field_id: value, ...})
- created_at — timestamptz NOT NULL
Индекс: (form_id, created_at DESC).

### API форм
- **`POST /api/forms/{form_id}/submit`** — ПУБЛИЧНЫЙ (без авторизации;
  формы заполняют посетители на киосках в LAN-сети). Тело:
  `{"data": {field_id: value, ...}}`. Валидация: data — объект. → 200
  `{"ok": true}`. (Заметка: публичная отправка — приемлемо для школьного
  LAN-киоска; rate-limiting — будущая задача.)
- **`GET /api/forms/submissions`** (admin) — список ответов; query:
  form_id (опц.), preset_id (опц.), limit (default 100). Элемент:
  {id, form_id, preset_id, preset_name (join), data, created_at}.
- **`DELETE /api/forms/submissions/{id}`** (admin) — удалить ответ (404).
- Определение формы для рендера приходит в составе пресета (slot content)
  — отдельный GET не нужен.

### Рендер формы (вьюер + клиенты)
- Поля: text → <input>, textarea → <textarea>, rating → звёзды/кнопки 1..5
  (тап/клик выбирает оценку), choice → кнопки/радио из options.
- required-поля подсвечиваются; перед отправкой — клиентская проверка.
- Кнопка отправки (submit_text) → POST /api/forms/{form_id}/submit {data};
  после успеха — success_text (форма скрывается/сбрасывается).
- В редакторе форма отображается как превью (поля видны, но отправка
  отключена, чтобы не создавать тестовые ответы).

### Admin: просмотр ответов
- Страница «Ответы форм» (/form-submissions): таблица (время, пресет/форма,
  данные — раскрытие/диалог), фильтры по пресету, удаление ответа.
- Ссылка из редактора пресета с формой (опционально).

## 4. Сводка backend
- Схемы слотов: типы `button`, `form` + валидация content (§1, §3).
- Миграция 0004: form_submissions (+ индекс). рукописная, batch для SQLite.
- Эндпоинты: GET /api/client/preset/{preset_id} (kiosk-token);
  POST /api/presets/{id}/use-template (admin);
  POST /api/forms/{form_id}/submit (публичный);
  GET /api/forms/submissions + DELETE /api/forms/submissions/{id} (admin).
- Seed: шаблоны (§2).
- Тесты: button/form валидация; client/preset/{id}; use-template;
  submit (публичный, валидация data); submissions list/delete + роли;
  миграция 0004 up/down.

## 5. Сводка admin
- PresetEditor: конфиг button (text, action_type, url/preset_id select,
  style) и form (title, builder полей: type/label/required/options,
  submit/success text); form_id генерит при создании формы.
- Галерея «Шаблоны» + «Создать из шаблона».
- Страница «Ответы форм» (/form-submissions).
- Display.tsx + SlotRenderer: рендер button (кликабельно, goto_preset →
  смена экрана, open_url → window.open; стек «Назад»), рендер form
  (поля + отправка POST /api/forms/{form_id}/submit + success).
- types.ts: ButtonContent, FormContent, FormField, FormSubmission.

## 6. Сводка clients (Windows + Android)
- SlotRenderer-аналоги: рендер button (тап → goto_preset: загрузить
  /client/preset/{id} и переключить экран, open_url → внешний браузер;
  кнопка «Назад» — стек), рендер form (поля + тап-ввод + отправка
  POST /api/forms/{form_id}/submit).
- Паритет Windows ↔ Android. Не ломать активацию/polling/heartbeat/оффлайн.

## 7. Ограничения
- Обратная совместимость: существующие пресеты/типы слотов не ломаются.
- Без новых npm/pip зависимостей.
- Полные файлы без «...»; >400 строк — разбить.
- Пароли/секреты не литералом.
- Контракт API не ломать (только добавления).

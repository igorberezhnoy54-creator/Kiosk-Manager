# PROGRESS

## Phase 0 — DONE
Files:
- kiosk/DECISIONS.md
- kiosk/README.md
- kiosk/docs/DATA_MODEL.md
- kiosk/docs/API.md
- kiosk/.env.example
- kiosk/.gitignore
- kiosk/docker-compose.yml
- kiosk/PROGRESS.md
Next: Phase 1
Notes: Phase 0 завершена. Спецификация и корневые файлы созданы. DECISIONS.md содержит 10 ADR и раздел Open questions / TODO.

## Phase 1 — DONE
Files:
- kiosk/backend/requirements.txt
- kiosk/backend/Dockerfile
- kiosk/backend/.env.example
- kiosk/backend/alembic.ini
- kiosk/backend/alembic/env.py
- kiosk/backend/alembic/script.py.mako
- kiosk/backend/alembic/versions/0001_initial.py
- kiosk/backend/app/config.py
- kiosk/backend/app/db.py
- kiosk/backend/app/auth.py
- kiosk/backend/app/models/__init__.py
- kiosk/backend/app/models/users.py
- kiosk/backend/app/models/kiosks.py
- kiosk/backend/app/models/presets.py
- kiosk/backend/app/models/slots.py
- kiosk/backend/app/models/media.py
- kiosk/backend/app/models/events.py
- kiosk/backend/app/schemas/__init__.py
- kiosk/backend/app/schemas/auth.py
- kiosk/backend/app/schemas/kiosk.py
- kiosk/backend/app/schemas/preset.py
- kiosk/backend/app/schemas/media.py
- kiosk/backend/app/schemas/client.py
Next: Phase 2
Notes: Phase 1 завершена. Ядро: SQLAlchemy 2 (Uuid + JSON/JSONB variant), pydantic-settings, JWT HS256 + bcrypt, рукописная миграция 0001_initial (6 таблиц + индексы). Все .py прошли py_compile. alembic.ini добавлен вне дерева (необходим для upgrade head).

## Phase 2 — DONE
Files:
- kiosk/backend/app/main.py
- kiosk/backend/app/routers/__init__.py
- kiosk/backend/app/routers/auth.py
- kiosk/backend/app/routers/kiosks.py
- kiosk/backend/app/routers/presets.py
- kiosk/backend/app/routers/media.py
- kiosk/backend/app/routers/client.py
- kiosk/backend/app/routers/events.py
- kiosk/backend/app/routers/health.py
- kiosk/backend/app/services/__init__.py
- kiosk/backend/app/services/media_service.py
- kiosk/backend/app/services/preset_service.py
- kiosk/backend/scripts/seed.py
- kiosk/backend/tests/conftest.py
- kiosk/backend/tests/test_smoke.py
- kiosk/backend/tests/test_admin.py
Next: Phase 3
Notes: Phase 2 завершена. Все роутеры по контракту (ошибки всегда {"detail","code"}), POST /api/auth/password добавлен (docs/API.md обновлён), PATCH /presets/{id} принимает slots (полная замена), media содержит url, events — плоский массив. Seed: school/school89, 2 пресета, 2 киоска. Тесты разделены (правило 400 строк); pytest запустить можно после pip install.

## Phase 3 — DONE
Files:
- kiosk/admin/package.json
- kiosk/admin/vite.config.ts
- kiosk/admin/tsconfig.json
- kiosk/admin/index.html
- kiosk/admin/.env.example
- kiosk/admin/src/main.tsx
- kiosk/admin/src/App.tsx
- kiosk/admin/src/api/client.ts
- kiosk/admin/src/auth/AuthContext.tsx
- kiosk/admin/src/styles/main.css
- kiosk/admin/src/pages/Login.tsx
- kiosk/admin/src/pages/Kiosks.tsx
- kiosk/admin/src/types.ts
- kiosk/admin/src/utils/format.ts
Next: Phase 4
Notes: Phase 3 завершена. Каркас: Vite+TS+AntD 5 (ru), QueryClient, AuthContext с localStorage и авто-refresh, axios-interceptor 401→refresh→retry, таблица киосков с CRUD/rotate-token/назначением пресета. types.ts/format.ts — вспомогательные модули (< 400 строк).

## Phase 4 — DONE
Files:
- kiosk/admin/src/pages/Presets.tsx
- kiosk/admin/src/pages/PresetEditor.tsx
- kiosk/admin/src/pages/Media.tsx
- kiosk/admin/src/pages/Settings.tsx
- kiosk/admin/src/pages/Logs.tsx
- kiosk/admin/src/components/SlotGrid.tsx
- kiosk/admin/src/components/OrientationToggle.tsx
- kiosk/admin/src/components/MediaPicker.tsx
- kiosk/admin/src/components/SlotPreview.tsx
- kiosk/admin/src/components/SlotContentForm.tsx
Next: Phase 5
Notes: Phase 4 завершена. Редактор пресетов: сетки 1×1/2×1/2×2/3×2/1×3, превью aspect-ratio 16/9↔9/16, тумблер ориентации, все типы слотов, сохранение slots через PATCH (полная замена). Media upload/delete, Logs с фильтрами, Settings (смена пароля через POST /api/auth/password).

## Phase 5 — DONE
Files:
- kiosk/clients/windows/package.json
- kiosk/clients/windows/electron-builder.yml
- kiosk/clients/windows/main.js
- kiosk/clients/windows/preload.js
- kiosk/clients/windows/config.example.json
- kiosk/clients/windows/renderer/index.html
- kiosk/clients/windows/renderer/app.js
- kiosk/clients/windows/renderer/styles.css
Next: Phase 6
Notes: Phase 5 завершена. Electron 30: kiosk-окно fullscreen/frameless/alwaysOnTop, блокировка Alt+F4/Ctrl+W/F11, автозапуск setLoginItemSettings, preload contextBridge (api.call/getConfig/quit). Рендерер: активация, polling 60с, heartbeat 30с, CSS-grid по orientation, localStorage-кэш, оффлайн-бейдж. node --check OK.

## Phase 6 — DONE
Files:
- kiosk/clients/android/build.gradle
- kiosk/clients/android/settings.gradle
- kiosk/clients/android/gradle.properties
- kiosk/clients/android/app/build.gradle
- kiosk/clients/android/app/src/main/AndroidManifest.xml
- kiosk/clients/android/app/src/main/assets/renderer.html
- kiosk/clients/android/app/src/main/assets/activation.html
- kiosk/clients/android/app/src/main/java/com/school/kiosk/MainActivity.kt
- kiosk/clients/android/app/src/main/java/com/school/kiosk/KioskAdminReceiver.kt
- kiosk/clients/android/app/src/main/java/com/school/kiosk/ApiClient.kt
- kiosk/clients/android/app/src/main/java/com/school/kiosk/PresetRenderer.kt
- kiosk/clients/android/app/src/main/java/com/school/kiosk/Config.kt
- kiosk/clients/android/app/src/main/res/xml/device_admin.xml
- kiosk/clients/android/app/src/main/res/values/strings.xml
- kiosk/clients/android/app/src/main/res/values/themes.xml
- kiosk/README_ANDROID.md
Next: Phase 7
Notes: Phase 6 завершена. WebView+LockTask+DeviceAdminReceiver, EncryptedSharedPreferences, Retrofit+корутины, applyPreset через evaluateJavascript, рендерер паритетный Windows-клиенту. res/xml + strings/themes добавлены (минимумы сборки). Boot-receiver не зарегистрирован (permission объявлена) — см. DECISIONS.md. XML провалидирован.

## Phase 7 — DONE
Files:
- kiosk/deploy/install_redos8.sh
- kiosk/deploy/update.sh
- kiosk/deploy/backup.sh
- kiosk/systemd/kiosk-manager-backend.service
- kiosk/systemd/kiosk-manager-backup.service
- kiosk/systemd/kiosk-manager-backup.timer
- kiosk/nginx/kiosk-manager.conf
- kiosk/scripts/dev_start.sh
- kiosk/README_DEPLOY.md
- kiosk/README.md
- kiosk/DECISIONS.md
Next: none
Notes: Phase 7 завершена. Идемпотентный install_redos8.sh (dnf/PostgreSQL/venv/systemd/nginx/firewalld/SELinux, пароль БД openssl rand -base64 18), update.sh, backup.sh (pg_dump+rsync, ротация 7 дней), timer бэкапа 03:00 (+backup.service вне дерева), nginx-конф, dev_start.sh, README_DEPLOY.md; README.md и DECISIONS.md обновлены (Completion report). bash -n и nginx -t OK. Проект завершён.

## QA-сессия — исправление багов (после Phase 7)

Повод: жалоба «многие функции не работают». Проведён аудит тремя
параллельными QA-агентами (backend / frontend-admin / clients), баги
найдены и исправлены.

Исправлено (корень):
- Сохранение пресета с существующими слотами → 500 (UNIQUE preset_id,row,col;
  INSERT раньше DELETE). Фронт возвращён к одному PATCH.
- Media stored-XSS: расширение из MIME (не из имени файла), svg/вне-whitelist
  → 415 (docs/API.md обновлён).
- Удаление медиа, на которое ссылаются слоты → 409.
- SQLite: PRAGMA foreign_keys=ON (каскадное удаление kiosk_events).
- UTCDateTime: datetime в API с offset UTC (убран сдвиг времени в админке).
- Глобальный обработчик 500 → {"detail","code":"internal_error"}.
- Валидация: null не-NULL полей → 422; пустой serial → NULL; LIKE-инъекция
  в search экранирована; content слотов по типу; гонка serial → 409.
- Клиенты: CSP-стили (Android), таймаут fetch + блокировка навигации
  (Windows), паритет кэша/события активации, redactHeader токена, детект 409.

Проверки: backend pytest — 58 passed; frontend tsc + npm run build — чисто;
node --check клиентов — OK; сохранение пресета и media-XSS фикс — вживую
на :8000. Решения — в DECISIONS.md (раздел «QA-сессия»).

## Веб-вьюер контента (после Phase 7)

По запросу: вывод контента пресета через веб-страницу + пользователь
с правами только на неё.

Добавлено:
- Backend: роль `display`; эндпоинты GET /api/display/presets и
  /api/display/presets/{id} (app/routers/display.py); зависимости
  AdminPanelUser (admin/viewer) и DisplayUser (display/admin) в auth.py;
  админ-GET-эндпоинты теперь пускают только admin/viewer (display — 403);
  preset_service.build_preset_payload (вынесено из build_client_preset);
  StaticFiles mount /media (dev-fallback, в проде — nginx); seed-
  пользователь display/display89.
- Frontend: страница /display (Display.tsx) — fullscreen-рендер пресета
  (grid, orientation, url/image/video/text/html), выбор пресета,
  Fullscreen API, polling 30с, автоскрытие контролов; ролевой роутинг
  (App.tsx: display → /display, admin/viewer → админка; viewer на
  /display — редирект); Login.tsx — редирект по роли; AuthContext.login
  возвращает user; стили .display-* в main.css; прокси /media в
  vite.config.ts.
- Docs: API.md (раздел Display), DATA_MODEL.md (роль display),
  DECISIONS.md (раздел «Веб-вьюер контента»), README.md (учётка + раздел).

Проверки: backend pytest — 72 passed (+14 test_display.py); frontend
tsc + npm run build — чисто; вживую через прокси :5173 — display-логин,
список/контент пресетов, блокировка админ-эндпоинтов (403), раздача
/media (200). Демо-пресеты восстановлены в состояние сида.

## Виджеты + интерактивное меню столовой (после display-фичи)

Запрос: «больше функционала в пресетах (как в ViPlex) + интерактивные
экраны для столовой». Контракт — docs/FEATURE-widgets-menu.md.
Реализовано тремя параллельными агентами (backend / admin / display),
сведено и протестировано лидом.

Добавлено:
- Backend: 5 виджет-типов слотов (clock/ticker/countdown/slideshow/menu)
  + валидация content; модель menu_items + миграция 0002 (рукописная);
  CRUD /api/menu-items + /categories (admin/viewer чтение, admin запись);
  /api/display/menu-items (роль display); media delete 409 при ссылке из
  menu_items; preset_service включает media_id slideshow в media[];
  seed 8 демо-блюд (идемпотентно); tests/test_widgets_menu.py (22 теста).
- Admin: WidgetSlotConfig.tsx (конфигуратор 5 виджетов) в PresetEditor;
  страница Menus.tsx (CRUD блюд: категории, цена, наличие, фото через
  MenuImagePicker); роут /menu-items + пункт «Меню столовой».
- Display: DisplayWidgets.tsx (Clock/Ticker/Countdown/Slideshow) +
  DisplayMenuBoard.tsx (интерактивная доска: вкладки категорий, карточки
  блюд, цена, бейдж наличия, деталь по тапу); стили в main.css.
- Docs: FEATURE-widgets-menu.md (контракт), API.md, DATA_MODEL.md,
  DECISIONS.md, README.md обновлены.

Проверки: backend pytest — 94 passed (72 + 22); frontend tsc + build
чисто; миграция 0002 применена к dev.db (0001→0002), seed идемпотентен;
e2e на живом бэкенде — CRUD меню, image_url, ролевой доступ (display
читает/не пишет 403, гость 401), валидация виджет-слотов (ticker без
texts → 422) — всё зелёное; тестовые остатки убраны, в БД 8 демо-блюд.

## Управление пользователями + дашборд (после виджетов)

Запрос: «улучшить систему». Контракт — docs/FEATURE-users-dashboard.md.
Два параллельных агента (backend / admin), сведено и протестировано лидом.

Добавлено:
- Backend: CRUD /api/users (только admin; создание/роль/пароль/удаление
  с защитой «единственный admin» и «нельзя себя»); /api/stats (дашборд:
  киоски online/total, пресеты, блюда, медиа, пользователи, события/
  ошибки 24ч, последние события); schemas/user.py, schemas/stats.py;
  tests/test_users_stats.py (29 тестов). Миграция не потребовалась.
- Admin: страница Users.tsx (CRUD, role-теги, скрытие self/единственного
  admin); Dashboard.tsx (карточки статистики + последние события + быстрые
  ссылки); лендинг /dashboard для admin/viewer; AdminOnly для /users;
  utils/roles.ts; apiErrorMessage понимает вложенный detail={detail,code}.
- Docs: FEATURE-users-dashboard.md (контракт), API.md, DECISIONS.md,
  README.md обновлены.

Проверки: backend pytest — 123 passed (94 + 29); frontend tsc + build
чисто; вживую — users CRUD (дубль 409, viewer 403 на /users / 200 на
/stats), stats (киоски 2/0, блюда 8, ошибки 24ч) — зелёное. Тестовые
остатки пресетов («1», «11») убраны, демо-киоскам восстановлены
привязки через seed (киоск ссылался на удалённый тестовый пресет).

## QA-баг-хант (после users+dashboard)

Два параллельных QA-агента (backend / frontend) проверили всю систему;
нашли и исправили 5 багов; pytest — 131 passed.

Исправлено backend:
- DELETE /api/users/{id} → 500 при FK-ссылках (presets.created_by /
  media.uploaded_by) → 409 conflict.
- price блюда меню без диапазона (1e10/inf → 500 на PostgreSQL /
  price:null) → Field(ge/le) границ numeric(10,2) → 422.
- DELETE /api/media/{id} гонка с созданием блюда → 500 → 409.
- +5 регрессионных тестов на рабочее поведение (дубли слотов, второй
  admin, online-порог stats, окно 24ч).

Исправлено frontend:
- виджет-типы слотов показывали «Неизвестный тип» в превью редактора;
- placeholder поиска киосков обещал поиск по серийнику (бэкенд ищет
  только по имени).

Не исправлены (теоретические гонки, задокументированы в DECISIONS.md):
delete_preset vs назначение киоска (PostgreSQL); save_upload vs удаление
пользователя. Проверено и чисто: guardrails users, stats, валидация
виджет-слотов, menu_items, FK-каскады, обработчики ошибок, JWT,
клиентские эндпоинты, auth-цикл (нет регресса «постоянных перезагрузок»).

## Свободный редактор пресетов (после users+dashboard)

Запрос: «полностью переработай редактор пресетов… как у аналогичных
проектов… в конце отлови все баги и исправь». Изучены аналоги (Odoo/
Yodeck/VNNOX/Elementi — WYSIWYG-канвас, drag/resize, слои, инспектор,
percent-позиционирование). Контракт — docs/FEATURE-freeform-editor.md.
Три параллельных агента (backend / admin / clients) + два QA-агента;
сведено и протестировано лидом.

Добавлено:
- Backend: миграция 0003 (slots += x/y/width/height/z_index; row/col
  стали NULLABLE; UNIQUE(preset_id,row,col) сохранён — несколько NULL не
  конфликтуют); валидация SlotInput (free-form или grid, координаты 0–100,
  границы int-колонок); preset_service/ClientSlot несут геометрию;
  tests/test_freeform.py + test_qa_freeform.py.
- Admin: WYSIWYG drag-and-drop редактор (PresetEditor + components/editor/:
  канвас, drag/resize 4 угла на нативных pointer-событиях без зависимостей,
  палитра 10 типов, инспектор X/Y/W/H + z-порядок + контент, слои,
  undo/redo, snap 5%, хоткеи); общий SlotRenderer (превью = итоговый
  экран); free-form рендер Display.tsx; конвертация legacy grid→free при
  открытии; aspect-канвас (useFitCanvas).
- Clients: Windows (slot-content.js) + Android (renderer.html) — free-form
  рендер (absolute по x/y/w/h/z) + grid-фолбэк; aspect-locked канвас
  (letterbox) — WYSIWYG-паритет с редактором/вьюером на любом aspect.
- Docs: FEATURE-freeform-editor.md (контракт), API.md, DATA_MODEL.md,
  DECISIONS.md, README.md обновлены.

QA (2 агента) — найдено и исправлено 5 багов:
- backend: integer-переполнение z_index/order_idx/position (500→422);
  free-form со старыми row/col ложно дедуплицировался (+ отравление
  UNIQUE); удаление media не учитывало ссылки slideshow;
- frontend: обрезка resize-маркеров (overflow:clip + clip-margin);
  «уезжающий» фиксированный угол при resize со snap.

Проверки: backend pytest — 149 passed (141 + 8); frontend tsc + build
чисты; миграция 0003 применена к dev.db (0002→0003), upgrade/downgrade/
повторный upgrade на временной БД (CASCADE/UNIQUE/FK целы); живой прогон —
free-form сохранение/чтение/валидация (z_index=1e30 → 422), геометрия
точная (x/y/w/h/z round-trip).

## Интерактивные экраны (после свободного редактора)

Запрос: интерактивные экраны — кнопки с переходами между экранами,
шаблоны экранов, формы с сбором ответов. Контракт —
docs/FEATURE-interactive-screens.md. Реализовано четырьмя параллельными
агентами (backend / admin / Windows / Android), сведено и протестировано
лидом.

Добавлено:
- Backend: типы слотов `button` + `form` с валидацией content
  (schemas/preset.py — button: text/action_type/url/preset_id; form:
  form_id/title/fields[]/type/label/required/options; нарушение → 422
  validation_error); модель `form_submissions` + миграция 0004 (form_id
  БЕЗ FK, preset_id FK → presets SET NULL, индекс (form_id, created_at
  DESC)); эндпоинты GET /api/client/preset/{preset_id} (kiosk-token,
  404), POST /api/presets/{id}/use-template (admin, копия is_template=
  false), публичный POST /api/forms/{form_id}/submit (data — объект,
  иначе 422) + admin GET /api/forms/submissions (фильтры form_id/
  preset_id/limit) и DELETE /api/forms/submissions/{id} (200/404);
  seed — 4 пресета-шаблона is_template=true (scripts/template_presets.py,
  идемпотентно); tests/test_interactive*.py.
- Admin: конфигуратор кнопки (ButtonConfig.tsx) и построитель формы
  (FormBuilder.tsx) в PresetEditor (form_id генерится при создании
  формы); страница «Шаблоны» (Templates.tsx) + «Создать из шаблона»;
  страница «Ответы форм» (FormSubmissions.tsx, /form-submissions);
  рендер button (goto_preset → смена экрана + стек «Назад», open_url →
  window.open) и form (поля + отправка + success) в Display.tsx /
  SlotRenderer.tsx; types.ts (ButtonContent, FormContent, FormField,
  FormSubmission).
- Clients: Windows (slot-content.js + app.js) и Android (interactive.js
  / renderer.js / PresetRenderer.kt / MainActivity.kt / ApiClient.kt) —
  рендер button (тап → goto_preset: загрузить /api/client/preset/{id} и
  переключить экран, open_url → внешний браузер; кнопка «Назад» — стек)
  и form (поля + тап-ввод + отправка POST /api/forms/{form_id}/submit);
  Android SlotDto несёт free-form-геометрию (Gson round-trip); Android
  renderer.html разбит на asset-файлы (renderer.css / interactive.js /
  renderer.js) + CSP `file:`.
- Docs: FEATURE-interactive-screens.md (контракт), API.md,
  DATA_MODEL.md, DECISIONS.md, README.md обновлены.

Проверки: backend pytest — 188 passed (149 + 39); frontend tsc + build
чисты; живой прогон всех под-фич (валидация button/form, client/preset/
{id}, use-template, submit / submissions / delete + роли admin/viewer/
гость) — зелёный; миграция 0004 upgrade/downgrade/повторный upgrade на
временной БД (таблица + индекс + FK целы).

Открытые вопросы:
- Клиенты (Windows/Android) не тестировались на физическом устройстве —
  нет toolchain (gradle / electron-builder) в среде сборки; паритет
  рендереров button/form обеспечен по коду (стек навигации, отправка
  формы, внешний браузер для open_url).
- Android renderer.html разбит на asset-файлы + CSP `file:` — требует
  проверки на устройстве (CSP может отклонить подресурсы file:).

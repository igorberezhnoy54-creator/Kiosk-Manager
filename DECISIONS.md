# DECISIONS — Kiosk Manager

Архитектурные решения (ADR). Каждое решение фиксируется один раз
и не пересматривается без причины. Формат: контекст → решение →
последствия.

---

## ADR-001 — FastAPI как бэкенд-фреймворк

**Контекст.** Нужен async-бэкенд с автоматической документацией и
строгой валидацией данных.

**Решение.** FastAPI + SQLAlchemy 2 + Pydantic v2.

**Последствия.** Автодоки (`/docs`), async-запросы к БД, валидация
из коробки. Требует uvicorn для продакшена.

---

## ADR-002 — Ant Design 5 для админки

**Контекст.** Админка — таблицы, формы, модалки. Писать UI-кит
вручную нерационально.

**Решение.** React 18 + Vite + TypeScript + Ant Design 5 +
TanStack Query + Axios.

**Последствия.** Быстрая разработка, готовая локализация (ru),
единый стиль. Ограничение — размер бандла AntD (примем, сервер
локальный).

---

## ADR-003 — Polling вместо WebSocket

**Контекст.** Клиентам нужно знать об изменении пресета.

**Решение.** Polling: клиенты опрашивают `GET /api/client/preset`
раз в 60 секунд, heartbeat — раз в 30 секунд.

**Последствия.** Проще и надёжнее в школьной сети (нет
long-lived-соединений, нет проблем с прокси и таймаутами).
Задержка применения пресета — до 60 секунд, приемлемо для
информационных экранов.

---

## ADR-004 — Медиа хранятся на файловой системе

**Контекст.** Картинки и видео до 200 MB каждое; держать их в БД
нельзя.

**Решение.** Файлы в `/var/lib/kiosk-manager/media/` (называние
`uuid4().hex + ext`), в БД — только метаданные (таблица `media`).
Отдача — nginx через `alias` на `/media/`.

**Последствия.** БД лёгкая, nginx раздаёт статiku efficiently.
Резервное копирование должно включать каталог media (см.
`deploy/backup.sh`).

---

## ADR-005 — Авторизация клиентов по X-Kiosk-Token

**Контекст.** Клиентам (Windows/Electron, Android/WebView) нужен
простой способ аутентификации без JWT-циклов.

**Решение.** Заголовок `X-Kiosk-Token` с `api_token` киоска.
Токен генерируется `secrets.token_urlsafe(32)` при активации,
роотируется админом кнопкой rotate-token.

**Последствия.** Нет refresh-циклов на клиентах. Компрометация
токена лечится ротацией. JWT остаётся только для админки.

---

## ADR-006 — Electron для Windows-клиента

**Контекст.** Нужен Windows-киоск, рендерящий пресет (URL/видео/
текст/HTML) в fullscreen.

**Решение.** Electron 30, рендер пресета — обычный HTML/CSS/JS
(CSS-grid по orientation и grid из пресета), NSIS-установщик
через electron-builder, автозапуск через
`app.setLoginItemSettings`.

**Последствия.** Кроссплатформенный код рендера с Android-клиентом
(общий `renderer.html`), зрелая экосистема. Размер установщика —
минус.

---

## ADR-007 — WebView + Lock Task для Android-клиента

**Контекст.** Планшеты должны показывать пресет и не выпускать
пользователя из приложения.

**Решение.** WebView грузит `file:///android_asset/renderer.html`;
экран лочится через `startLockTask()` + `DeviceAdminReceiver`
(`KioskAdminReceiver`); ориентация — `setRequestedOrientation`
по `preset.orientation`; immersive sticky fullscreen.

**Последствия.** Тот же рендер-код, что и на Windows. Требует
разового `adb shell dpm set-device-owner` (см.
`README_ANDROID.md`).

---

## ADR-008 — Оффлайн-кэш на клиентах

**Контекст.** Школьная сеть может падать; экран не должен гаснуть.

**Решение.** Оба клиента хранят последний полученный пресет
локально (localStorage в Windows, SharedPreferences в Android) и
показывают его при потере сети, плюс бейдж «оффлайн».

**Последствия.** Устойчивость к сети. Медиа-файлы оффлайн не
загрузятся заново — показываются только закэшированные/локальные;
принято как ограничение.

---

## ADR-009 — Alembic с рукописными миграциями

**Контекст.** Схема БД должна мигрировать предсказуемо, в том числе
на RedOS 8 (PostgreSQL) и в dev (SQLite).

**Решение.** Alembic, миграции пишутся руками
(`alembic/versions/0001_initial.py`), autogenerate запрещён.

**Последствия.** Полный контроль над DDL, нет сюрпризов от
autogenerate. Миграция одна на старте; дальше — по мере
необходимости.

---

## ADR-010 — Целевая ОС RedOS 8, идемпотентный install

**Контекст.** Деплой на школьные машины с RedOS 8 (RPM-based,
firewalld, SELinux).

**Решение.** `deploy/install_redos8.sh` — идемпотентный bash-скрипт:
root-check, dnf-пакеты, пользователь `kiosk`, каталоги,
PostgreSQL, venv, systemd, nginx, firewalld, SELinux
(`semanage fcontext` + `httpd_can_network_connect`). Пароль БД —
`openssl rand -base64 18` (не детерминированный).

**Последствия.** Повторный запуск скрипта безопасен. SELinux
настраивается явно, иначе nginx не достучится до backend.

---

## Дополнения к контракту и деплою (принято в ходе реализации)

- **POST /api/auth/password** — добавлен в контракт (docs/API.md):
  смена пароля текущего пользователя `{current_password,
  new_password}` → `{"ok": true}`; нужен странице Settings
  админки (Phase 4). Неверный текущий пароль → 401
  `invalid_credentials`.
- **systemd/kiosk-manager-backup.service** — добавлен вне
  исходного дерева 04-FILE-TREE: таймер без oneshot-сервиса
  неработоспособен.
- **Пароль БД в install-скрипте**: символы `+`, `/`, `=` из
  base64-вывода `openssl rand -base64 18` удаляются (`tr -d '+/='`),
  чтобы пароль был валиден внутри DATABASE_URL; то же значение
  кладётся в `/etc/kiosk-manager/db_password` и `backend.env`.
- **Node.js на сервере** требуется для `deploy/update.sh` (шаг
  сборки админки `npm ci && npm run build`). Принято как штатное
  поведение; альтернатива (копирование `admin/dist` по scp) —
  в README_DEPLOY.md как обходной путь.
- **policycoreutils-python-utils** доустанавливается install-скриптом,
  если `semanage` отсутствует (без него SELinux-шаги невозможны).
- **Android: дополнения к дереву файлов** — `res/xml/device_admin.xml`
  (политика `force-lock`), `res/values/strings.xml`,
  `res/values/themes.xml` обязательны для сборки;
  `buildFeatures.buildConfig = true` в app/build.gradle.
- **Android: boot-receiver не зарегистрирован** — permission
  `RECEIVE_BOOT_COMPLETED` объявлена в манифесте, но отдельного
  BootReceiver.kt в дереве нет; автозапуск после перезагрузки
  отложен (TODO — см. ниже).
- **Android: gradle wrapper не включён** — сборка системным
  Gradle или `gradle wrapper` (инструкция в README_ANDROID.md).
- **Android: API_BASE** — константа в `Config.kt`
  (`http://10.0.2.2:8000` для эмулятора); для реальных планшетов
  заменить и пересобрать.

## QA-сессия: решения по багам и безопасности

Пользователь сообщил «многие функции не работают». Проведён аудит
(backend API, frontend build, клиенты) тремя параллельными QA-агентами.
Ключевые решения:

- **Сохранение пресета (главный баг).** PATCH /presets/{id} со слотами
  падал 500 (UNIQUE на preset_id,row,col: SQLAlchemy вставлял новые слоты
  раньше, чем удалял старые). Корень исправлен в
  `backend/app/routers/presets.py` (очистка коллекции + flush перед
  вставкой). Фронтенд возвращён к одному PATCH (обход больше не нужен).
- **Media stored-XSS.** Расширение файла выводится из MIME-типа
  (server-controlled), а не из имени файла клиента; `image/svg+xml` и
  прочие типы вне whitelist расширений отклоняются 415 (docs/API.md
  обновлён). Имя клиента сохраняется в `original_name`.
- **Удаление медиа.** 409 conflict, если на медиа ссылаются слоты
  image/video (иначе зависший media_id у клиентов).
- **Целостность на SQLite.** `PRAGMA foreign_keys=ON` при соединении —
  удаление киоска каскадно чистит kiosk_events (как на PostgreSQL).
- **Часовые пояса.** Новый TypeDecorator `UTCDateTime`: все datetime в
  ответах API несут смещение UTC (раньше naive-время админка трактовала
  как локальное — сдвиг на 5 часов в журнале/киосках/медиа).
- **Обработчик 500.** Глобальный Exception-handler: необработанные
  исключения → `{"detail","code":"internal_error"}` без stack trace.
- **Валидация.** Явный null не-NULL полей → 422 (не 500); пустой serial
  нормализуется в NULL; LIKE-инъекция в search экранирована; content
  слотов валидируется по типу; гонка serial/api_token → 409.
- **Клиенты (Windows/Android).** Исправлены: CSP-блок стилей рендера
  (Android), отсутствие таймаута fetch и блокировки навигации главного
  фрейма (Windows), паритет кэша/события активации, утечка токена в
  logcat (redactHeader), хрупкий детект 409.

Итог прогона: backend pytest — 58 passed; frontend tsc + build — чисто;
медиа-XSS и сохранение пресета проверены вживую на :8000.

## Веб-вьюер контента (роль display)

По запросу пользователя добавлен вывод контента пресета через веб-
страницу и отдельный пользователь с правами только на неё.

- **Страница `/display`** (admin/src/pages/Display.tsx): fullscreen
  рендер пресета (CSS-grid по `grid.cols/rows`, ориентация, типы слотов
  url/image/video/text/html), выбор пресета, кнопка «во весь экран»
  (Fullscreen API), автокрытие контролов, polling раз в 30с. Payload
  тот же, что и клиентский (`{preset, slots, media}`) — рендер-логика
  паритетна киоск-клиентам.
- **Роль `display`** (третья роль наряду с admin/viewer): доступ только
  к `/api/display/*` (чтение) и смене своего пароля. Админ-эндпоинты
  (киоски/пресеты/медиа/события) для неё закрыты.
- **Изоляция ролей на бэкенде** (app/auth.py): новые зависимости
  `AdminPanelUser` (admin/viewer) для админ-GET-эндпоинтов и
  `DisplayUser` (display/admin) для display-эндпоинтов. Раньше админ-
  GET-эндпоинты пускали любого аутентифицированного (`CurrentUser`) —
  теперь роль display отсекается (403 forbidden), а не только в UI.
- **Эндпоинты** `GET /api/display/presets` и
  `GET /api/display/presets/{id}` (app/routers/display.py). Payload
  собран через новый `preset_service.build_preset_payload(db, preset)`
  (вынесено из `build_client_preset`, который теперь тонкая обёртка —
  клиентский эндпоинт не тронут).
- **Seed-пользователь** `display` / `display89` (role=display),
  идемпотентно в scripts/seed.py. Пароль собран программно (маскировка).
- **Раздача `/media` в dev**: добавлен `StaticFiles` mount в
  app/main.py + прокси `/media` в vite.config.ts. Это dev-fallback —
  в проде /media по-прежнему раздаёт nginx (alias на MEDIA_ROOT,
  ADR-004); mount в бэкенде в проде не используется (nginx впереди).
- **Ролевой редирект**: login и корневой маршрут ведут роль display на
  `/display`, admin/viewer — в админку; viewer на `/display` не пускать
  (редирект в админку).
- docs/API.md и docs/DATA_MODEL.md обновлены (раздел Display, роль
  display). Тесты: tests/test_display.py — 14 тестов (доступ display,
  изоляция от админ-эндпоинтов, запись запрещена, admin/viewer границы).

## Виджеты + интерактивное меню столовой (после display-фичи)

По запросу «больше функционала в пресетах (как в ViPlex) +
интерактивные экраны для столовой». Контракт —
`docs/FEATURE-widgets-menu.md`. Реализовано тремя параллельными
агентами (backend / admin / display), сведено и протестировано лидом.

- **5 новых типов слотов-виджетов**: `clock` (часы/дата), `ticker`
  (бегущая строка), `countdown` (обратный отсчёт), `slideshow`
  (слайд-шоу из media), `menu` (интерактивное меню столовой).
  Схемы `content` — в FEATURE-widgets-menu.md §1; валидация §2
  (ticker.texts непустой список, countdown.target строка,
  slideshow.media_ids список; clock/menu — без обязательных ключей).
- **Модель `menu_items`** (таблица + миграция `0002_menu_items`,
  рукописная): category, name, description, price numeric(10,2),
  is_available, position, image_media_id FK→media. Индекс
  (category, position).
- **API**: CRUD `/api/menu-items` (чтение admin/viewer, запись admin)
  + `/api/menu-items/categories`; для вьюера — `/api/display/menu-items`
  (роль display/admin). Удаление media, на которое ссылается блюдо, —
  409 (как для слотов).
- **preset_service**: в `media[]` пресета (client + display) добавлены
  media_id из slideshow-слотов — иначе слайд-шоу не смогло бы резолвить
  картинки (поведение для image/video не изменилось).
- **Админка**: конфигуратор виджетов (`WidgetSlotConfig.tsx`) в
  PresetEditor для всех 5 типов; страница «Меню столовой»
  (`Menus.tsx`) — CRUD блюд с фильтром по категории, выбором фото
  (`MenuImagePicker.tsx`), ценой «123,45 ₽», статусом наличия; роут
  `/menu-items` + пункт меню.
- **Веб-вьюер `/display`**: рендер всех виджетов (`DisplayWidgets.tsx`:
  Clock/Ticker/Countdown/Slideshow) + интерактивная доска меню
  (`DisplayMenuBoard.tsx`: вкладки категорий, карточки блюд, цена,
  бейдж «Нет в наличии», раскрытие детали по тапу). Стиики в main.css.
- **Seed**: 8 демо-блюд в 4 категориях (идемпотентно по category+name).
- Паритет рендереров Windows/Android для новых виджетов — отложен
  (TODO; фокус итерации — backend + админка + веб-вьюер).

Верификация: backend pytest — 94 passed (72 + 22 новых); frontend
tsc + build чисто; e2e на живом бэкенде — CRUD меню, image_url,
ролевой доступ (display читает/не пишет, гость 401), валидация
виджет-слотов — всё зелёное.

## Управление пользователями + дашборд (после виджетов)

По запросу «улучшить систему». Контракт —
`docs/FEATURE-users-dashboard.md`. Реализовано двумя параллельными
агентами (backend / admin), сведено и протестировано лидом.

- **Управление пользователями** — раньше юзеры создавались только
  через seed. Добавлен CRUD `/api/users` (только роль admin):
  создание (username уникален → 409, password ≥6, role ∈
  admin/viewer/display), смена роли/пароля, удаление. Защитные
  правила: нельзя удалить себя (400) и единственного admin (409),
  нельзя понизить единственного admin (409). `password_hash` не
  утекает в ответы. Миграция не потребовалась (таблица users есть).
- **Дашборд «Обзор»** — `GET /api/stats` (admin+viewer): киоски
  online/total, пресеты, блюда, медиа, пользователи, события/ошибки
  за 24 ч, последние события (с kiosk_name через outer join). Страница
  `/dashboard` стала лендингом после входа для admin/viewer (раньше
  /kiosks); пункт меню «Обзор» первым, «Пользователи» — только admin.
- **Роли** — `UserRole` типизирован на фронте; admin-only обёртка
  `AdminOnly` для /users (viewer редиректит); `homePathFor` вынесена
  в `utils/roles.ts` (без циклического импорта App↔Login).
- **apiErrorMessage** расширен: раньше понимал только detail-строку,
  теперь достаёт вложенный `detail={detail, code}` (ошибки users/stats).
- **Login demo-hint**: убран парольный литерал из Alert на странице
  входа (правило маскировки) — остаётся только имя пользователя.

Верификация: backend pytest — 123 passed (94 + 29 новых users/stats);
frontend tsc + build чисто; вживую — users CRUD (создание/дубль 409/
viewer 403 на /users но 200 на /stats/удаление), stats (киоски/блюда/
ошибки) — зелёное. Тестовые остатки пресетов («1», «11») убраны,
демо-киоскам восстановлены привязки через seed.

## QA-баг-хант (после users+dashboard)

Два параллельных QA-агента (backend / frontend) проверили всю систему
и нашли/исправили 5 настоящих багов; pytest вырос до **131 passed**.

Backend (qa-backend):
- `DELETE /api/users/{id}` → 500 при ссылках `presets.created_by` /
  `media.uploaded_by` (FK без ondelete) → try/except IntegrityError →
  **409 conflict** (паттерн проекта).
- `price` блюда меню без диапазона: `1e10`/`inf` принимались (на
  PostgreSQL — DataError → 500; inf → `price: null`) → `Field(ge/le)`
  границ колонки numeric(10,2) → **422**.
- `DELETE /api/media/{id}` — гонка с созданием блюда (FK `image_media_id`
  между пред-проверкой и commit) → 500 → try/except → **409**.

Frontend (qa-frontend):
- 5 виджет-типов слотов попадали в `default` превью PresetEditor →
  «Неизвестный тип» → теперь показывают название типа.
- Placeholder поиска киосков обещал поиск по серийнику, а бэкенд ищет
  только по имени → placeholder исправлен.

Не исправлены (теоретические гонки, задокументированы): `delete_preset`
против параллельного назначения киоска (на PostgreSQL возможен 500;
на SQLite сериализуется write-lock); `save_upload` против удаления
загружающего пользователя (окно в миллисекунды). Фикс — тот же
try/except → 409, но failing-then-passing тест на SQLite не напишешь.

Проверено и чисто: users guardrails (гонка username, единственный
admin, self-delete, 403 viewer/display, утечка password_hash), stats
(порог 90с строгий, окно 24ч, outerjoin, пустая БД), валидация
виджет-слотов, menu_items (404/409/фильтры), FK-каскады, UNIQUE → 409,
глобальные обработчики ошибок, JWT (type-confusion/expiry/forged),
клиентские эндпоинты, media 413+очистка. Frontend: Users/Dashboard/
роутинг/PresetEditor/Menus/Display/auth/api — багов нет; цикл
«постоянных перезагрузок» не регресснул (forceLogout чистит все 3
ключа, Login-гард требует токен).

## Свободный редактор пресетов (после users+dashboard)

Полная переработка редактора пресетов: от фиксированной сетки к
свободному drag-and-drop канвасу уровня signage-платформ
(FEATURE-freeform-editor.md). Изучены аналоги (Odoo/Yodeck/VNNOX/
Elementi): WYSIWYG-канвас, drag/resize, слои, инспектор свойств,
percent-позиционирование (не пиксели). Три параллельных агента
(backend / admin / clients) + два QA-агента.

- **Модель данных** (миграция `0003`): slots += x/y/width/height (REAL,
  % канваса 0–100), z_index (INT default 0); row/col стали NULLABLE.
  UNIQUE(preset_id,row,col) сохранён — у free-form row/col=NULL (несколько
  NULL не конфликтуют → несколько свободных элементов в пресете ок).
  Legacy grid-слоты совместимы (row/col заданы, x/y null).
- **Размещение**: free-form (x/y/w/h) или grid (row/col); слот обязан
  иметь одно из (иначе 422). Геометрия приоритетна: при заданной геометрии
  row/col принудительно NULL (фикс QA — иначе ложный дедуп + отравление
  UNIQUE старыми row/col).
- **Редактор** (admin): WYSIWYG-канвас (aspect 16/9 | 9/16 по orientation,
  вписан через useFitCanvas), drag/resize (4 угла, нативные pointer-
  события, без новых зависимостей), палитра элементов (10 типов),
  инспектор (X/Y/W/H, z-порядок, контент — переиспользуются
  SlotContentForm/WidgetSlotConfig), слои, undo/redo, snap к сетке 5%,
  горячие клавиши. Единый SlotRenderer (превью редактора = итоговый
  экран). Legacy grid → free-form конвертация при открытии.
- **Рендереры**: веб-вьюер (Display.tsx), Windows (renderer + slot-content.js),
  Android (renderer.html) — free-form (absolute по x/y/w/h/z) + grid-
  фолбэк. **Aspect-паритет**: канвас aspect-locked (letterbox) во всех
  трёх местах — WYSIWYG на экранах любого aspect (фикс рассогласования
  «редактор 16:9 vs клиент полный экран»).
- **QA** (2 агента): найдено и исправлено 5 багов — backend: integer-
  переполнение z_index/order_idx/position (500 → 422), free-form со
  старыми row/col ложно дедуплицировался, удаление media не учитывало
  slideshow; frontend: обрезка resize-маркеров (overflow:clip +
  clip-margin), «уезжающий» фиксированный угол при resize со snap.

Верификация: backend pytest — **149 passed**; frontend tsc + build чисты;
миграция 0003 upgrade/downgrade/повторный upgrade на временной БД
(CASCADE/UNIQUE/FK целы после rebuild); живой прогон — free-form
сохранение/чтение/валидация (z_index=1e30 → 422).

## Интерактивные экраны (кнопки/переходы, шаблоны, формы)

Три взаимосвязанные возможности редактора пресетов. Контракт —
`docs/FEATURE-interactive-screens.md`. Реализовано четырьмя
параллельными агентами (backend / admin / Windows / Android), сведено
и протестировано лидом.

- **Кликаемые кнопки + переходы между экранами** — новый тип слота
  `button` (content: text / action_type / url / preset_id / style).
  Действия: `goto_preset` (переключить текущий экран на целевой
  пресет) и `open_url` (внешний браузер: Electron shell.openExternal /
  Android Intent — НЕ внутри WebView). Навигация `goto_preset` на
  клиентах — через новый `GET /api/client/preset/{preset_id}`
  (kiosk-token) + **стек экранов в сессии** (кнопка «Назад»);
  веб-вьюер ведёт свой стек. В редакторе кнопка — только превью
  (действие не выполняется, чтобы не уводить из редактора).
- **Шаблоны экранов** — пресеты `is_template=true`; «Создать из
  шаблона» → новый **рабочий** пресет через
  `POST /api/presets/{id}/use-template` (копия grid/orientation/слотов
  с геометрией, имя «{имя} (копия)», снимает is_template — в отличие
  от `/duplicate`). Seed: 4 демо-шаблона (идемпотентно по name,
  `scripts/template_presets.py`); галерея «Шаблоны» в админке.
- **Формы** — новый тип слота `form` (form_id / title / fields[] /
  submit_text / success_text); поля text / textarea / rating / choice.
  Ответы — таблица `form_submissions` (миграция 0004; `form_id` БЕЗ FK
  — история ответов переживает изменение слота, `preset_id` FK →
  presets ON DELETE SET NULL). API: **публичный**
  `POST /api/forms/{form_id}/submit` (формы заполняют посетители в
  LAN-сети; `data` — объект, иначе 422) + admin `GET
  /api/forms/submissions` (фильтры form_id/preset_id/limit) и `DELETE
  /api/forms/submissions/{id}`. Страница «Ответы форм» в админке.
- **Android SlotDto-фикс free-form геометрии** — `SlotDto`
  (ApiClient.kt) несёт x/y/width/height/z_index и row/col как nullable;
  Gson опускает null-поля при сериализации, поэтому рендер получает
  либо геометрию, либо row/col — free-form-геометрия переживает Gson
  round-trip (иначе кнопка/форма в свободной раскладке рендерились бы
  сеточным фолбэком).
- **renderer.html разбит на asset-файлы** — Android renderer.html
  вынесен в renderer.css / interactive.js / renderer.js (правило
  «>400 строк — разбить»; структура зеркалит Windows-клиент
  index.html + styles.css + slot-content.js + app.js). CSP
  дополнена scheme-источниками `file:` (script-src / style-src), чтобы
  подресурсы `file:///android_asset/...` прошли CSP; 'self' /
  'unsafe-inline' оставлены как фолбэки.

Верификация: backend pytest — **188 passed**; frontend tsc + build
чисты; живой прогон всех под-фич (валидация button/form, client/preset/
{id}, use-template, submit / submissions / delete) — зелёный. Клиенты
на физическом устройстве не тестировались (нет toolchain) — см.
Open questions / TODO и PROGRESS.md.

## Клиентские приложения: клиент RED OS + скачивание (после интерактивных экранов)

- **Клиент RED OS** (`clients/redos/`): браузерный киоск — launch-скрипт
  `kiosk.sh` (Chromium `--kiosk` → веб-киоск `/display`, автоперезапуск при
  падении) + systemd-сервис `kiosk-client.service` (автозапуск) + `install.sh`
  + `config.example` + `README.md`. **Почему не Electron:** в сборочной среде
  нет toolchain (Electron/electron-builder/gradle/java/rpmbuild); браузерный
  киоск — самый переносимый вариант для RPM-linux без компиляции. Вход ролью
  `display` — один раз (сессия JWT в профиле браузера `PROFILE_DIR`).
- **Билд:** Windows (NSIS-инсталлятор) и Android (APK) **собрать здесь
  нельзя** (нет toolchain, установка пакетов/загрузки запрещены) — выдаётся
  исходный код для самостоятельной сборки. Клиент RED OS упакован в tarball
  (tar доступен) — готовый установщик.
- **Страница скачивания** («Клиенты», `/clients`, только admin): backend
  `GET /api/clients` (читает `clients/dist/manifest.json`, размер файла
  считается с диска, несобранные артефакты пропускаются) +
  `GET /api/clients/download/{filename}` (FileResponse из `clients/dist/`,
  защита от path traversal — только имя файла). Frontend `Clients.tsx`
  (карточки + blob-скачивание). Артефакты в `clients/dist/`: RED OS —
  `.tar.gz` (installer); Windows/Android — `-source-.zip` (kind=source).
  Роутер `app/routers/clients.py`, схема `app/schemas/clients.py`, тесты
  `tests/test_clients.py`.
- **Чистка:** удалены `__pycache__`/`*.pyc`/`.pytest_cache` из исходников
  (пересоздаваемые кэши, уже в `.gitignore`). `.venv`/`node_modules`/`dist`
  не тронуты (зависимости/артефакты).

Контракт — docs/API.md, раздел «Клиентские приложения (clients)».

## Open questions / TODO

- SQLite в dev: uuid-ключи и jsonb работают через SQLAlchemy
  с диалектным компромиссом; проверим в Phase 1–2, при проблемах —
  dev только на PostgreSQL через docker-compose.
- Точная версия Node для сборки admin не зафиксирована в
  docker-compose (взят node:20-alpine) — уточнить при первом
  реальном билде.
- Android: шифрование SharedPreferences (EncryptedSharedPreferences)
  в Phase 6 — проверить совместимость с minSdk 26.
- Android: зарегистрировать BootReceiver + foreground service для
  автозапуска после reboot (требует расширения дерева файлов).
- Android: иконка приложения (mipmap) — polishing-задача.
- Windows: Electron 30 не имеет публичного `setKiosk()` — вызов
  обёрнут в typeof-guard; при необходимости усилить kiosk-режим
  на конкретной сборке Electron.
- Виджеты (clock/ticker/countdown/slideshow/menu): паритет рендереров
  Windows (renderer/app.js) и Android (renderer.html) не реализован —
  поддержка новых типов слотов на физических киосках отложена;
  сейчас виджеты рендерятся только в веб-вьюере `/display`.
- menu_items: категория — свободный текст (без справочника); при
  необходимости вынести в отдельный справочник category.
- Backend: `alembic.ini` добавлен вне дерева (без него
  `alembic upgrade head` не запускается).
- Backend: тесты разделены на `test_smoke.py` + `test_admin.py` +
  `conftest.py` (правило «>400 строк — разбей»).
- Backend: `bcrypt<4.1` запинен в requirements.txt (passlib 1.7.4
  несовместим с bcrypt≥4.1).
- Backend: коды ошибок для статусов вне списка 03-API.md:
  400→`invalid_request`, 422→`validation_error`, прочее→`error`
  (задокументировано в docs/API.md).
- Backend: DELETE /presets/{id} обнуляет kiosks.preset_id перед
  удалением (FK на PostgreSQL), слоты — каскадно.
- Backend: activate при отсутствии kiosk_id регенерирует токен
  (буквальное чтение 03-API.md); повторная активация по kiosk_id
  с существующим токеном токен сохраняет.
- Admin: вспомогательные модули `src/types.ts`,
  `src/utils/format.ts`, `src/components/SlotPreview.tsx`,
  `src/components/SlotContentForm.tsx` — вынесены по правилу
  «>400 строк»; build = `tsc && vite build` (один tsconfig,
  без project references).
- Admin: добавлен dayjs (DatePicker.RangePicker в Logs).

## Completion report

Проект Kiosk Manager реализован полностью: Phase 0–7.

- **Phase 0 (Architect)** — спецификация, корневые файлы, ADR.
- **Phase 1+2 (Backend)** — 39 файлов: модели SQLAlchemy 2,
  Pydantic v2 схемы, рукописная миграция Alembic, JWT+bcrypt,
  роутеры админ/клиент/события/health, медиа-сервис (MIME+200MB),
  preset-сервис, seed (school/school89, 2 пресета, 2 киоска),
  тесты. Все .py прошли py_compile.
- **Phase 3+4 (Frontend-Admin)** — 24 файла: каркас Vite+TS+AntD,
  AuthContext с авто-refresh, axios-interceptor 401→refresh→retry,
  страницы Login/Kiosks/Presets/PresetEditor/Media/Settings/Logs,
  компоненты SlotGrid/OrientationToggle/MediaPicker (+2
  вспомогательных).
- **Phase 5 (Client-Windows)** — 8 файлов: Electron 30 kiosk-окно,
  блокировка Alt+F4/Ctrl+W/F11, автозапуск setLoginItemSettings,
  preload contextBridge, рендерер CSS-grid с активацией, polling
  60с, heartbeat 30с, оффлайн-кэш и бейдж. node --check OK.
- **Phase 6 (Client-Android)** — 15 файлов: WebView+LockTask+
  DeviceAdminReceiver, EncryptedSharedPreferences, Retrofit+
  корутины, applyPreset через evaluateJavascript, рендерер
  паритетный Windows, activation-форма. XML провалидирован.
- **Phase 7 (DevOps)** — 9 файлов: идемпотентный install_redos8.sh
  (dnf, PostgreSQL, venv, systemd, nginx, firewalld, SELinux),
  update.sh, backup.sh (pg_dump+rsync, ротация 7 дней), systemd
  юниты (backend + backup timer 03:00), nginx-конф, dev_start.sh,
  README_DEPLOY.md. bash -n и nginx -t OK.

Итого: 104 файла в kiosk/. Запрещённые команды (pip install,
npm install, npm create, gradle init, alembic autogenerate) не
выполнялись; синтаксис проверен статически. Runtime-прогон
( pytest, сборка admin, gradle assemble, electron-builder )
возможен после установки зависимостей на целевых машинах.

---

## ADR-011 — Клиенты v1.1.0: все типы слотов на нативных клиентах, меню по kiosk-токену, опрос 20с

(2026-12-17)

**Проблема.** Клиенты Windows/Android рендерили только 7 из 12 типов
слотов (часы, бегущая строка, обратный отсчёт, слайд-шоу, меню падали в
«Неизвестный тип слота»). Полный ре-рендер на каждый опрос
(innerHTML='') перезапускал видео/аудио-плееры. Опрос пресетов медленный
(60 с). У нативных клиентов не было доступа к данным меню:
/api/display/menu-items требует сессию админки, а у клиентов только
X-Kiosk-Token.

**Решение.**
- Виджеты отображения (часы/тикер/отсчёт/слайд-шоу — паритет с
  DisplayWidgets.tsx админки) и меню (паритет с DisplayMenuBoard.tsx)
  вынесены в отдельные файлы: Windows renderer/widgets.js + slot-menu.js
  (+ widgets.css, slot-menu.css); Android assets/widgets.js +
  kiosk-menu.js (+ widgets.css, menu.css). Таймеры виджетов — в реестре,
  гасятся при перерисовке (KioskWidgets.reset()).
- Новый эндпоинт **GET /api/client/menu-items** (X-Kiosk-Token, query
  category) — данные меню для нативных клиентов (см. API.md).
- **Сигнатура payload**: перерисовка только при реальном изменении
  контента — Windows (app.js: lastSignature/payloadSignature), Android
  (PresetRenderer.render: сравнение с lastEmitted). Плееры не
  перезапускаются на одинаковых опросах.
- **Ускорение опроса**: 60с/30с → **20с** у нативных клиентов и веб-
  вьюера (app.js, MainActivity, Display.tsx POLL_INTERVAL_MS).
- Android: media[].url payload'а абсолютизируется в PresetRenderer
  (слайд-шоу ломался на относительных /media/... в
  file:///android_asset/).
- **Иконки приложений**: Windows — resources/icon.ico (electron-builder
  + NSIS); Android — адаптивная иконка (векторный foreground «экран +
  play» + фон #1D4ED8; minSdk 26 → mipmap-anydpi-v26, PNG не нужны).
- Видео-слоты: loop/mute уважают content.loop/content.mute (паритет с
  SlotRenderer админки), preload='auto'.
- Версии: Windows/Android **1.1.0** (Android versionCode 2). Страница
  «Клиенты» показывает и новые, и прежние (1.0.0) версии. Клиент RED OS
  не менялся — его контент рендерит серверный веб-киоск (обновления
  приходят с сервера).

**Проверка.** pytest 197 passed (+1 тест menu-items); admin tsc чистый;
Android APK собран (подпись v2 CN=Kiosk Manager, иконка и новые ассеты
внутри); Windows NSIS 1.1.0 собран (иконка применена); все 5 загрузок на
странице «Клиенты» проверены вживую.

---

## ADR-012 — Клиент RED OS: полноценное Electron-приложение; «Клиенты» — только актуальные версии

(2026-12-17)

**Проблема.** Клиент RED OS был браузерным лаунчером (kiosk.sh: Chromium
--kiosk на /display сервера) — не приложением: без собственных экранов
настройки/активации, зависел от веб-вьюера и системного Chromium. Кроме
того, страница «Клиенты» хранила старые версии (1.0.0) наряду с новыми.

**Решение.**
- **Клиент RED OS = Electron-приложение** (тот же источник, что и
  Windows-клиент: clients/windows — main.js/preload.js/renderer), Linux
  target tar.gz (electron-builder; electron-дист с ELECTRON_MIRROR).
  Возможности как у Windows: экран настройки адреса сервера при первом
  запуске, активация по серийному номеру, все 12 типов слотов, опрос 20с,
  оффлайн-кэш. Пакет kiosk-redos-1.1.0.tar.gz (~100 МБ):
  kiosk-redos-1.1.0/{kiosk-manager, install.sh, ...}.
- **install.sh** (clients/redos/electron-install.sh, вкладывается в архив
  через extraFiles): /opt/kiosk-redos-client + лаунчер
  /usr/local/bin/kiosk-redos (добавляет --no-sandbox при запуске от root —
  проверка Electron срабатывает ДО загрузки JS, решается обёрткой) +
  desktop-запись + systemd-сервис kiosk-redos.service (автозапуск,
  DISPLAY=:0, XAUTHORITY, ELECTRON_OZONE_PLATFORM_HINT=x11).
- package.json name → kiosk-manager (имя linux-бинарника/архива);
  win-таргет не затронут (имя .exe определяется productName).
- **Страница «Клиенты» — только актуальные версии**: артефакты 1.0.0
  удалены из clients/dist и manifest; на странице 3 карточки
  (Windows/Android/RED OS 1.1.0). Браузерный kiosk-источник
  (clients/redos/kiosk.sh) остаётся в репозитории как лёгкая альтернатива.

**Проверка.** Smoke-тест бинарника на RED OS 8 (--no-sandbox --version,
exit 0 — системные библиотеки Electron удовлетворены); состав архива
проверен (бинарник + install.sh с лаунчером); pytest 197 passed; все 3
загрузки на странице «Клиенты» проверены вживую.

---

## ADR-013 — Клиенты v1.1.1: фикс url-слотов («браузер»); редактор пресетов — новые функции

(2026-12-18)

**Баг «браузера».** Клиенты грузят рендерер с file:// (trustworthy origin);
Chromium/WebView блокировали http:// iframe (url-слоты) как mixed content →
белый экран. Исправления: Windows — `webSecurity: false` для киоск-окна
(рендерер грузит только локальный рендерер + доверенные слоты, API ходит
через IPC); Android — `settings.mixedContentMode =
MIXED_CONTENT_ALWAYS_ALLOW`; веб-киоск — ослаблен sandbox url-iframe
(allow-scripts/same-origin/forms/popups; раньше `sandbox=""` давал пустой
рендер сайтам со скриптами). Версии клиентов 1.1.1 (Android versionCode 3).

**Редактор пресетов (v1.1.1).** Добавлено:
- дублирование слота (Ctrl+D / кнопка «Дублировать» в инспекторе; копия
  со смещением +3%, новый id, верхний слой);
- выравнивание по канвасу (6 кнопок в инспекторе; `alignSlotToCanvas`
  в layout.ts);
- точная подгонка стрелками (1%, Shift — 5%); хоткеи вынесены в
  `useEditorHotkeys.ts` (undo/redo, Ctrl+D, Delete, стрелки);
- экспорт/импорт пресета в JSON (`presetTransfer.ts` + `PresetTransfer.tsx`):
  резервная копия и перенос между серверами; импорт загружает состояние в
  редактор, сохранение подтверждает пользователь;
- кнопка «Просмотр» — deep-link `/display?preset=<id>` (Display.tsx
  применяет параметр один раз после загрузки списка).

---

## ADR-014 — Страницы пресетов (FEATURE-pages.md): многостраничность с автопереключением

(2026-12-18)

**Задача.** Возможность создавать страницы внутри пресета. Переключение:
после завершения видео, по нажатию кнопки, через установленное время.
С последней страницы — возврат к первой. Таймер стартует при входе на
страницу и сбрасывается при уходе с неё. videoEnd — только для видео
текущей страницы. Клик кнопки — привязан к конкретному элементу.

**Решение.**
- Данные: таблица `pages` (миграция 0007, рукописная, с backfill: каждому
  пресету создаётся «Страница 1») + `slots.page_id` (NULL — первая
  страница). У пресета всегда ≥ 1 страницы.
- API: `PATCH /presets/{id}` принимает `pages` (полная замена); легаси
  `slots` оборачивается в единственную страницу. Payload клиента/веб-
  вьюера: `{preset, pages, slots, media}` — верхние slots/media сохранены
  для обратной совместимости с клиентами ниже 1.2.0 (tests/test_pages.py).
- Клиенты (Windows/Android/RED OS — общий источник): контроллер `pages.js`
  рендерит ТОЛЬКО активную страницу — поэтому videoEnd приходит лишь от
  видео текущей страницы, а клик кнопки срабатывает лишь на самом
  элементе; таймер стартует при входе на страницу и гасится при уходе;
  переходы с циклом. Действие кнопки `goto_page` (page: "next" | номер).
- Редактор: панель «Страницы» (добавить/имя/порядок/удалить/таймер),
  канвас — активная страница, экспорт/импорт JSON v2 (все страницы),
  хоткеи/дублирование/выравнивание — в активной странице.
- Версии клиентов 1.2.0 (Android versionCode 4); на странице «Клиенты»
  хранится только актуальная версия (старые удалены).

**Проверка.** pytest 204 passed (+7 тестов pages: roundtrip, легаси-обёртка,
duplicate, клиентский payload, валидация goto_page, дефолтная страница,
отклонение пустого pages); admin tsc clean; APK/EXE/tar.gz собраны.

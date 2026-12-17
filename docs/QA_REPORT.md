# QA-отчёт: Kiosk Manager (интерактивные экраны + общая система)

Дата: 2026-12-17. Тестировщик: лид-агент (subagent-QA упал с TRANSPORT-
ошибкой дважды — инфраструктура субагентов нестабильна, поэтому
тестирование проведено непосредственно лидом).

## Состояние на момент тестирования

- Backend: FastAPI, PostgreSQL-совместимый слой, dev БД SQLite `dev.db`,
  миграция на **0004** (head). Сервер live на `:8000`.
- Frontend: React 18 + Vite 5 + TS + AntD 5, dev-сервер `:5173`.
- Clients: Windows (Electron 30), Android (Kotlin/WebView) — исходники.
- Фича «интерактивные экраны» (кнопки/переходы, шаблоны, формы) —
  реализована 4 агентами, интегрирована.

## Что тестировалось и результаты

### 1. Backend — ЮНИТ/ИНТЕГРАЦИОННЫЕ ТЕСТЫ
- `pytest tests/` → **188 passed, 0 failed** (включая 39 тестов
  интерактивных экранов: валидация button/form, use-template,
  client/preset/{id}, forms submit/submissions/delete, роли, миграция
  0004 up/down на временной БД).
- Дубль тестов (test_interactive.py + сплиты) устранён: оригинал
  удалён, покрытие сохранено (сплиты полны — 17 тест-функций).

### 2. Backend — ЖИВОЙ API e2e (40 проверок, :8000)
Комплексный e2e (python urllib) — **40 ok, 0 issues**:
- auth: login admin (200), неверный пароль (401 invalid_credentials),
  запрос без токена (401);
- kiosks: создание (api_token=null на создании), дубль serial (409),
  rotate-token (401→новый токен), поиск; viewer читает (200) / пишет (403);
- presets+slots: валидный button(goto_preset)+form(rating) → 200;
  button open_url без url → 422; form без полей → 422; x=150 → 422;
  duplicate → 200;
- templates: 4 шаблона is_template (seed); use-template → копия
  is_template=false (200); viewer use-template → 403;
- forms: публичный submit → 200 {ok:true}; data не-объект → 422;
  submissions list (admin) → 200 с preset_name; viewer → 403; delete → 200;
- client: preset (kiosk-token) → 200; heartbeat → 200;
  client/preset/{id} (навигация) → 200; несуществующий id → 404;
  битый токен → 401;
- display: presets/menu-items (роль display) → 200; kiosks (display) → 403;
- menu-items: создание (200); price 1e10 → 422;
- stats: admin → 200; display → 403;
- media: upload png → 200 (url /media/...); delete → 200.
Формат ошибок везде `{"detail","code"}` — соблюдён.

### 3. Frontend
- `npx tsc --noEmit` → exit 0; `npm run build` → успешно (3176+ модулей).
- Code review самого рискованного нового кода:
  - `pages/Display.tsx` (навигация): стек экранов корректен
    (goto_preset push текущего + смена selectedId; «Назад» pop; ручной
    выбор сбрасывает стек); free-form/grid режимы; поллинг 30с не сбрасывает
    навигацию (queryKey по selectedId).
  - `components/DisplayForm.tsx` (отправка формы): валидация required,
    POST /forms/{form_id}/submit, success_text + автосброс 8с, превью-режим
    без отправки; ложный сброс при поллинге предотвращён structural sharing
    TanStack Query (стабильные ссылки при неизменённых данных).
- Страницы Templates.tsx / FormSubmissions.tsx / конфигураторы ButtonConfig /
  FormBuilder — сборка/типы чистые, code review агентом-разработчиком.

### 4. Clients (статическая проверка; toolchain отсутствует)
- `node --check` → OK для всех JS: windows/{main,preload,renderer/app,
  renderer/slot-content}, android/assets/{interactive,renderer}.
- Android renderer.html разбит на asset-файлы (renderer.css/interactive.js/
  renderer.js) — структурно валиден.
- Code review агентом: рендер button/form, навигация (стек/назад),
  open_url во внешний браузер (Electron shell.openExternal / Android
  Intent.ACTION_VIEW), отправка формы (fetch + fallback через Kotlin-мост),
  **фикс SlotDto** (раньше терял free-form геометрию x/y/w/h/z — latent-баг).

### 5. Документация (согласованность с кодом)
- docs/API.md: use-template, forms (submit/submissions/delete),
  client/preset/{id}, типы слотов button/form — присутствуют и совпадают
  с реальными эндпоинтами.
- docs/DATA_MODEL.md: таблица form_submissions, button/form content,
  is_template, валидация — согласованы.
- DECISIONS.md: раздел «Интерактивные экраны»; README.md/PROGRESS.md —
  обновлены.

## Найденные баги

**Критичных/высоких багов в системе НЕ найдено.** Все проверенные
подсистемы работают корректно.

Замечания низкой важности (не чинились, не блокируют):
1. **Rating `max`**: DisplayForm поддерживает опциональное `max` поля
   rating (по ум. 5, лимит 10), но базовый `FormField`/FormBuilder его не
   exposе — фактически всегда 5. Косметика/будущее улучшение.
2. **Удалённый пресет в вьюере**: если goto_preset ведёт на удалённый
   пресет, канвас показывает пустой экран (404 не обрабатывается явно) —
   принято как минимальное решение агентом, edge-case.
3. **FormSubmissions**: ключи данных — uuid полей (метки полей не
   резолвятся) — косметика.

## Что НЕ удалось протестировать

- **Frontend в браузере** (рантайм-рендер вьюера/редактора, drag-and-drop,
  интерактив кнопок/форм «в живую») — нет headless-браузера в этом
  окружении; проверено сборкой + типами + code review.
- **Clients на устройстве/эмуляторе** (Windows Electron, Android APK):
  нет toolchain (electron/gradle) — только статическая вычитка +
  node --check. Требуют проверки на реальном устройстве: загрузка
  asset-ресурсов Android под CSP `file:`, навигация, отправка форм,
  free-form-рендер (после фикса SlotDto).

## Заключение

Система **работоспособна**: backend полностью проверен (188 юнит-тестов +
40 live-e2e), frontend собирается и прошёл typecheck + review ключевого
кода, клиенты статически валидны, документация согласована с кодом.
Фича «интерактивные экраны» (кнопки + переходы, шаблоны, формы + сбор
ответов) реализована и проверена end-to-end на уровне API.

Рекомендации:
1. Прогнать клиентов на устройстве/эмуляторе (Android APK + Electron) —
   особенно free-form-рендер и CSP asset-загрузку.
2. При возможности — browser-тест вьюера/редактора (drag-and-drop,
   интерактив).
3. Косметика: rating max, метки полей в ответах форм, обработка 404
   удалённого пресета в вьюере.

# FEATURE: Управление пользователями + Дашборд

Контракт двух улучшений админ-панели. Единый источник правды для
backend/frontend агентов. Контракт = закон.

## 1. Управление пользователями (users)

Сейчас пользователи создаются только через seed. Добавляем CRUD
через API и страницу в админке. Таблица `users` уже существует
(id, username, password_hash, role, created_at) — **миграция не нужна**.

### Роли
`admin` (полный доступ), `viewer` (чтение админки), `display`
(только веб-вьюер). Роль — одна из трёх.

### API (все — только роль admin, заголовок Bearer)
Префикс `/api/users`. Ошибки в формате `{"detail","code"}`.

- GET    /api/users — список:
  `[{id, username, role, created_at}]` (без password_hash!)
- POST   /api/users — `{username, password, role}` → создаёт;
  200 → `{id, username, role, created_at}`.
  Валидация: username непустой, уникален (иначе 409 conflict);
  password ≥ 6 символов (иначе 422); role ∈ {admin,viewer,display}
  (иначе 422). Пароль хэшируется bcrypt.
- PATCH  /api/users/{id} — `{role?, password?}` (хотя бы одно);
  200 → обновлённый пользователь. 404 если нет. Валидация role/password
  как в POST. Смена роли/пароля другого пользователя — можно.
- DELETE /api/users/{id} — 200 `{"ok": true}`; 404 если нет.
  **Защитные правила (409 conflict / 400 invalid_request):**
  - нельзя удалить самого себя;
  - нельзя удалить единственного admin (если после удаления admin-ов
    не останется);
  - нельзя понизить роль единственного admin до non-admin через PATCH
    (409), чтобы не потерять доступ к системе.

### Frontend (админка)
- Страница «Пользователи» (`/users`), доступ **только admin**
  (viewer редиректит на /dashboard или /kiosks; пункт меню скрыт у viewer).
- Таблица: username, role (Color-тег: admin=blue, viewer=default,
  display=green/purple), created_at, действия.
- Модалка создания: username, password, role (Select).
- Модалка/действия редактирования: смена role (Select), смена пароля
  (Input.Password), удаление (Popconfirm).
- React Query + message через AntdApp.useApp() + apiErrorMessage.

## 2. Дашборд (stats)

Обзор системы на главной странице админки.

### API
- GET /api/stats — доступ admin+viewer (AdminPanelUser). Ответ:
  ```
  {
    "kiosks":    {"total": int, "online": int},
    "presets":   int,
    "menu_items": int,
    "media":     int,
    "users":     int,
    "events_24h":  int,   // событий за последние 24 ч
    "errors_24h":  int,   // событий с event_type='error' за 24 ч
    "recent_events": [     // последние ~10 событий (новые сверху)
      {"id": int, "kiosk_id": uuid|null, "event_type": str,
       "kiosk_name": str|null, "created_at": str}
    ]
  }
  ```
  `online` — киоски с last_seen_at > now()-90s (та же логика, что
  is_online в kiosks). `recent_events` — джойн с kiosks для kiosk_name.

### Frontend (админка)
- Страница «Обзор» / Дашборд (`/dashboard`).
- **Лендинг после входа** для admin/viewer: `/` и редирект после
  login → `/dashboard` (вместо /kiosks). Пункт меню «Обзор» первым.
- Карточки статистики (AntD Statistic/Card): Киоски (online/total),
  Пресеты, Блюда меню, Медиа, Пользователи, События за 24 ч, Ошибки
  за 24 ч (красным если > 0).
- Список последних событий (recent_events): время, киоск, тип события
  (event_type). Ссылка «Все события» → /logs.
- Быстрые ссылки: Киоски, Пресеты, Меню, Медиа, Настройки.
- Кнопка «Обновить» (refetch).

## 3. Тесты (backend)
- users: create (admin) → 200; дубль username → 409; невалидная роль/
  короткий пароль → 422; list (без password_hash); patch role/password;
  delete → 200; delete себя → 409/400; delete единственного admin →
  409; viewer не может ни одного user-эндпоинта (403); display — тоже.
- stats: admin/viewer → 200 со всеми полями; display → 403; без токена
  → 401; online-подсчёт корректен.

## 4. Ограничения
- Не ломать существующие эндпоинты/страницы.
- Пароли в тестах/коде не литералом (программная сборка, как в
  tests/helpers.py).
- Файл > 400 строк — разбить.

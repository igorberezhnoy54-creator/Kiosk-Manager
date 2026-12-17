# Kiosk Manager

Веб-приложение для школы: управление информационными киосками
(Windows-ПК и Android-планшеты) в коридорах.

- **Бэкенд** — FastAPI + PostgreSQL (SQLite для dev).
- **Админка** — React 18 + Vite + TypeScript + Ant Design 5.
- **Windows-клиент** — Electron 30 (NSIS-установщик).
- **Android-клиент** — Kotlin, WebView + Lock Task.
- **Деплой** — RedOS 8: nginx + systemd + PostgreSQL.

Демо-админ: **`school` / `school89`**; пользователь веб-вьюера:
**`display` / `display89`** (создаётся `backend/scripts/seed.py`).

## Структура

```
kiosk/
├── backend/    # FastAPI-бэкенд
├── admin/      # React-админка
├── clients/    # windows/ (Electron) + android/ (Kotlin)
├── deploy/     # скрипты установки/обновления/бэкапа
├── systemd/    # systemd-юниты
├── nginx/      # конфиг nginx
├── scripts/    # dev-скрипты
├── docs/       # DATA_MODEL.md, API.md
├── DECISIONS.md
└── PROGRESS.md
```

## Быстрый старт (dev)

### Вариант 1 — docker-compose

```bash
cd kiosk
cp .env.example .env
docker compose up -d --build
```

- Админка: http://localhost:5173
- API: http://localhost:8000/api (доки: /docs)
- PostgreSQL: localhost:5432 (пароль из `.env`)

### Вариант 2 — локально

Backend (Python 3.11):

```bash
cd kiosk/backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # DATABASE_URL=sqlite:///./dev.db для dev
alembic upgrade head
python scripts/seed.py # демо-админ school/school89, демо-данные
uvicorn app.main:app --reload --port 8000
```

Admin (Node 20+):

```bash
cd kiosk/admin
npm install
npm run dev            # http://localhost:5173, proxy /api → :8000
```

Или одним скриптом: `bash scripts/dev_start.sh`.

## Веб-вьюер контента

Страница `/display` выводит контент пресета в браузере (цифровая
вывеска): fullscreen-рендер сетки слотов (url/image/video/text/html)
с учётом ориентации, выбор пресета, режим «во весь экран» (Fullscreen
API), автообновление раз в 30 с, автоскрытие панелей управления.

- Доступ у роли **`display`** (демо-учётка `display` / `display89`) —
  только эта страница. Роль display не имеет доступа к админ-эндпоинтам
  API (киоски/пресеты/медиа/события — 403) и не может ничего изменять.
- Админка (`school` / `school89`) может открыть `/display` для
  предпросмотра.
- Payload вьюера идентичен клиентскому (`{preset, slots, media}`),
  поэтому рендер паритетен Windows/Android-киоскам.
- В dev медиа отдаёт бэкенд (статический mount `/media`); в проде —
  nginx (alias на MEDIA_ROOT).

## Виджеты и меню столовой

Помимо контентных слотов (url/image/video/text/html) пресеты
поддерживают виджеты — больше функционала «как в ViPlex»:

- **`clock`** — живые часы и дата;
- **`ticker`** — бегущая строка (новости, объявления);
- **`countdown`** — обратный отсчёт (до события/выпуска);
- **`slideshow`** — слайд-шоу из загруженных изображений;
- **`menu`** — интерактивное меню столовой.

**Меню столовой**: в админке — страница «Меню столовой» (`/menu-items`)
для управления блюдами (категория, название, описание, цена, наличие,
фото). На веб-киоске (`/display`) слот `menu` рендерит интерактивную
доску: вкладки категорий, карточки блюд с ценой «123,45 ₽» и бейджем
«Нет в наличии», тап по блюду — полное описание.

Виджеты настраиваются в редакторе пресета; рендерятся в веб-вьюере.
(Паритет рендереров Windows/Android-киосков для виджетов — в plans.)

Подробности — `docs/FEATURE-widgets-menu.md`.

## Редактор пресетов (свободный канвас)

Пресеты редактируются в WYSIWYG-редакторе (`/presets/{id}`) — свободный
drag-and-drop канвас вместо жёсткой сетки:

- элементы размещаются свободно (перетаскивание) и масштабируются
  (угловые маркеры), координаты — в процентах канваса (responsive);
- палитра из 10 типов элементов (text/image/video/url/html + виджеты
  clock/ticker/countdown/slideshow/menu);
- инспектор свойств (X/Y/W/H, порядок слоя, контент), панель слоёв,
  undo/redo, привязка к сетке, горячие клавиши;
- aspect канваса следует ориентации (16:9 ландшафт / 9:16 портрет),
  превью = итоговый экран;
- старые grid-пресеты конвертируются в free-form при открытии.

Рендер: веб-киоск (`/display`) показывает все типы, включая виджеты;
Windows/Android-клиенты показывают контентные слоты
(url/image/video/text/html) в свободной раскладке (паритет виджетов в
клиентах — будущая задача). Канвас aspect-locked (letterbox) везде —
WYSIWYG на экранах любого aspect.

Подробности — `docs/FEATURE-freeform-editor.md`.

## Интерактивные экраны

Пресеты поддерживают интерактивные элементы и шаблоны
(docs/FEATURE-interactive-screens.md):

- **`button`** — кликабельная кнопка с переходом: `goto_preset`
  (переключить экран на другой пресет; кнопка «Назад» — стек экранов)
  или `open_url` (внешний браузер);
- **`form`** — форма с полями (text / textarea / rating / choice) и
  сбором ответов от посетителей;
- **шаблоны экранов** — пресеты-шаблоны (`is_template`), «Создать из
  шаблона» → рабочий пресет; галерея «Шаблоны» в админке.

Настраивается в **редакторе пресетов** (конфигуратор кнопки и
построитель формы). Ответы форм просматриваются в админке — страница
**«Ответы форм» (`/form-submissions`)**: таблица ответов, фильтры по
пресету/форме, удаление ответа.

Подробности — `docs/FEATURE-interactive-screens.md`.

## Админ-панель: дашборд и пользователи

- **«Обзор» (`/dashboard`)** — лендинг после входа: карточки
  статистики (киоски online/total, пресеты, блюда, медиа, пользователи,
  события и ошибки за 24 ч), последние события, быстрые ссылки.
- **«Пользователи» (`/users`, только admin)** — управление учётками:
  создание пользователей с ролями admin/viewer/display, смена роли
  и пароля, удаление (с защитой от удаления единственного админа).

## Клиенты

- **Windows**: см. `clients/windows/README` внутри фазы 5;
  сборка `npm run dist` (NSIS-установщик).
- **Android**: см. `README_ANDROID.md` (активация через
  `adb shell dpm set-device-owner`).

## Деплой на RedOS 8

Полное руководство — `README_DEPLOY.md`. Кратко:

```bash
# на сервере с RedOS 8, от root, в каталоге с репозиторием:
bash deploy/install_redos8.sh
```

Скрипт идемпотентен (повторный запуск безопасен): ставит пакеты
через dnf, создаёт пользователя `kiosk`, БД PostgreSQL с паролем
`openssl rand -base64 18` (хранится в `/etc/kiosk-manager/db_password`),
venv, прогоняет миграции и seed, устанавливает systemd-юниты
(`kiosk-manager-backend`, ежедневный бэкап в 03:00), настраивает
nginx (`/api/` → backend, `/media/` →alias, статика админки),
firewalld и SELinux-контексты. В конце печатает URL и путь к паролю БД.

- Обновление: `deploy/update.sh` (git pull → миграции → сборка
  админки → restart). На сервере нужен Node.js для сборки admin.
- Бэкапы: `deploy/backup.sh` (pg_dump + rsync media, ротация 7 дней,
  `/var/backups/kiosk-manager/`).
- Учётка админа после seed: `school / school89` (пароль БД —
  отдельно, см. `/etc/kiosk-manager/db_password`).

## Документация

- `docs/DATA_MODEL.md` — схема БД.
- `docs/API.md` — API-контракт (контракт = закон).
- `DECISIONS.md` — 10 ADR.
- `PROGRESS.md` — прогресс по фазам.

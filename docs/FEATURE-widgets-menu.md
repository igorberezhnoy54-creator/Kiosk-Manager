# FEATURE: Виджеты + интерактивное меню столовой

Контракт расширения системы пресетов. Единый источник правды для
backend/frontend агентов. Контракт = закон; при расхождении сначала
обновить этот файл.

## 1. Новые типы слотов (виджеты)

К существующим типам слотов (`url`, `image`, `video`, `text`, `html`)
добавляются пять виджетов. Значение `type` слота — одно из:

    url | image | video | text | html | clock | ticker | countdown | slideshow | menu

Содержимое `content` (jsonb) по новым типам:

### clock — часы/дата
    {"format": "24h" | "12h",        // необяз., по умолчанию "24h"
     "show_seconds": bool,            // необяз., по умолчанию false
     "show_date": bool}               // необяз., по умолчанию true
Обязательных ключей нет. Рендер: живое время (+дата), обновляется
каждую секунду на клиенте.

### ticker — бегущая строка
    {"texts": [str, ...],            // ОБЯЗАТЕЛЬНО, непустой массив строк
     "speed": number}                 // необяз., секунд на цикл, по умолчанию 20
Рендер: горизонтальная бегущая строка (marquee) по texts.

### countdown — обратный отсчёт
    {"target": str,                   // ОБЯЗАТЕЛЬНО, ISO-8601 дата/время
     "label": str,                    // необяз., подпись над таймером
     "finished_text": str}            // необяз., текст по истечении
Рендер: Дн : Чч : Мм : Сс до `target`; после — `finished_text`.

### slideshow — слайд-шоу
    {"media_ids": [uuid-str, ...],    // ОБЯЗАТЕЛЬНО, массив id из media[]
     "interval_sec": number}          // необяз., секунд на слайд, по умолчанию 5
Рендер: циклическая смена картинок из media[] (по media_id) с интервалом.

### menu — интерактивное меню столовой
    {"category": str | null,          // необяз., фильтр по категории
     "show_images": bool,             // необяз., по умолчанию true
     "columns": number}               // необяз., колонок сетки блюд, по умолчанию 2
Данные блюд берутся отдельно из GET /api/display/menu-items (см. §3);
в самом content блюд нет. Рендер: категории + карточки блюд (интерактив
— см. §4).

## 2. Валидация content (backend)

Существующие типы (url/image/video/text/html) — как сейчас (обязательный
строковый ключ). Для новых типов:
- `ticker`: `texts` — список строк, непустой; иначе 422 validation_error.
- `countdown`: `target` — строка (ISO); иначе 422.
- `slideshow`: `media_ids` — список строк (uuid); иначе 422.
- `clock`, `menu`: обязательных ключей нет (применяются значения по
  умолчанию). Лишние ключи во всех типах разрешены (как и сейчас).

## 3. Модель данных: menu_items (меню столовой)

Таблица `menu_items` (одна общая «меню-доска»; категории — свободный
текст внутри записей):

- id — uuid PK
- category — varchar(64) NOT NULL   (напр. «Первое», «Супы», «Напитки»)
- name — varchar(128) NOT NULL
- description — text NULL
- price — numeric(10,2) NOT NULL    (рубли, 2 знака; по умолчанию 0)
- is_available — boolean NOT NULL DEFAULT true   (есть ли в наличии сегодня)
- position — int NOT NULL DEFAULT 0  (порядок сортировки внутри категории)
- image_media_id — uuid FK → media(id) NULL       (фото блюда)
- created_at — timestamptz NOT NULL
- updated_at — timestamptz NOT NULL

Индексы: `menu_items(category, position)`.

### API (админ — заголовок Bearer, роль admin; чтение admin+viewer)
- GET    /api/menu-items            — список; query: category (опц.)
- POST   /api/menu-items            — {category, name, description?, price,
                                      is_available?, position?, image_media_id?}
- PATCH  /api/menu-items/{id}       — любое из полей выше
- DELETE /api/menu-items/{id}       — снимает image_media_id-ссылку? нет:
                                      просто удаляет запись (FK on delete set null
                                      не нужен — запись удаляется целиком)
- GET    /api/menu-items/categories — uniq-список категорий (для фильтров)

Ответ элемента меню (MenuItemOut):
    {"id","category","name","description","price","is_available",
     "position","image_media_id","image_url","created_at","updated_at"}
где `image_url` — "/media/<filename>" если image_media_id задан и медиа
существует, иначе null.

### API (веб-вьюер — роль display+admin, заголовок Bearer)
- GET /api/display/menu-items       — список блюд для интерактивного меню;
                                      query: category (опц.). Тот же формат
                                      элемента, что MenuItemOut. Доступно
                                      роли display (и admin), НЕ viewer.

Удаление меню-элемента, на который ссылается картинка media, не ломает
media (связь идёт от menu_items к media, не наоборот).

## 4. Интерактив меню на/web-вьюере (/display)

Слот типа `menu` рендерится как интерактивная доска:
- chips/вкладки категорий (из данных блюд; если content.category задан —
  только эта категория);
- карточки блюд: фото (если show_images и image_url), название,
  описание, цена (формат «123,45 ₽»), бейдж «Нет в наличии» при
  is_available=false;
- тап/клик по карточке — раскрытие детали (описание целиком) — на
  touch-экранах и в браузере;
- сетка по columns; пустые категории не показываются.

Данные блюд для вьюера грузятся один раз (GET /api/display/menu-items)
и кешируются на время сессии вьюера (обновление по polling пресета не
требуется; можно перезагружать по кнопке «Обновить»).

## 5. Рендер виджетов на /display (React)

- clock: большие цифры времени, дата под ней; тик каждую секунду
  (setInterval), формат 12/24ч, секунды по show_seconds.
- ticker: CSS-анимация translateX бесконечная; скорость из speed.
- countdown: обновлять каждую секунду; после target — finished_text.
- slideshow: менять картинку каждые interval_sec; кэшировать URL из
  media[] по media_id.
- menu: см. §4.

Все виджеты рендерятся внутри ячейки сетки пресета (как и другие слоты),
занимая 100% ширины/высоты ячейки.

## 6. Клиенты Windows/Android (паритет — отложенная цель)

Рендереры clients/windows/renderer/app.js и clients/android/.../renderer.html
в этой итерации НЕ обязаны поддерживать новые виджеты (фокус — backend +
админка + веб-вьюер). Паритет вынести в отдельную итерацию (TODO).

## 7. Seed

Добавить в scripts/seed.py идемпотентно несколько демо-блюд меню
(3–5 категорий, с ценами, частями available), чтобы вьюер и админка
сразу показывали содержимое. Пароли не затрагиваются.

## 8. Тесты

- backend: валидация новых типов слотов (ticker/countdown/slideshow),
  CRUD menu_items + категории + /api/display/menu-items (роль display
  имеет доступ, viewer — 403), image_url резолвится.
-frontend: tsc + vite build должны проходить.

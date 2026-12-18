# FEATURE: Свободный редактор пресетов (free-form canvas)

Полная переработка редактора пресетов: от жёсткой сетки к
свободному drag-and-drop канвасу уровня коммерческих signage-платформ
(Odoo/Yodeck/VNNOX/Elementi). Контракт = закон для всех агентов.

## 0. Цель и обзор

Текущий редактор: фиксированная сетка (1×1…3×2), слот в ячейке.
Новый: **WYSIWYG-канвас** с произвольным размещением элементов
(drag), изменением размера (resize), слоями (z-index), инспектором
свойств, палитрой элементов. Позиционирование — **проценты** (0–100)
относительно канваса (responsive; не пиксели).

Элементы (типы слотов) — существующие: `text`, `image`, `video`, `url`,
`html`, `clock`, `ticker`, `countdown`, `slideshow`, `menu`. (Новые типы
в этой итерации не добавляем.)

## 1. Модель данных (миграция 0003)

Таблица `slots` расширяется free-form-позиционированием:

- Добавить колонки:
  - `x`        REAL NULL  — левый край, % ширины канваса (0–100)
  - `y`        REAL NULL  — верхний край, % высоты канваса (0–100)
  - `width`    REAL NULL  — ширина, % (0–100)
  - `height`   REAL NULL  — высота, % (0–100)
  - `z_index`  INTEGER NOT NULL DEFAULT 0 — порядок слоя (больше = выше)
- Сделать `row`, `col` **NULLABLE** (были NOT NULL). Для free-form
  слотов row/col = NULL; для legacy grid-слотов сохранены.
- UNIQUE(preset_id, row, col) **сохранить**: у free-form слотов row/col
  = NULL, а в SQL несколько NULL не конфликтуют → несколько свободных
  элементов в пресете допустимы. Grid-слоты по-прежнему дедуплицируются.

**Миграция `0003_freeform_slots.py`** (рукописная, down_revision=0002):
SQLite требует `op.batch_alter_table("slots", ...)` для изменения
nullable/добавления колонок — сохранить FK и UNIQUE-индекс при rebuild.
Downgrade: откатить колонки/nullable (batch). Проверить upgrade+downgrade
на временной БД.

`presets.grid` ({cols,rows}) и `orientation` остаются (orientation
задаёт aspect канваса: landscape 16:9, portrait 9:16; grid — legacy/
сетка-подсказка).

## 2. API

Схемы слота (`SlotInput`, `SlotOut` и пр.):
- `row`, `col` — стали `Optional[int]` (были обязательными ge=0 le=9).
- Добавить `x`, `y`, `width`, `height`: `Optional[float]` (0–100,
  Field(ge=0, le=100)); `z_index`: `int = 0`.
- Валидация: если заданы x/y/width/height — это free-form слот
  (row/col могут отсутствовать). Если заданы row/col (и x/y нет) —
  grid-слот. Пустой слот (ни того, ни другого) — 422.
- Дубли (row,col) для grid-слотов → 422 (как сейчас). Для free-form
  (row/col NULL) проверка дублей не применяется.

`PATCH /api/presets/{id}` (полная замена slots): принимает слоты с
x/y/width/height/z_index. Сохранять как есть.

Ответы (GET preset / client preset / display preset): слоты несут
x/y/width/height/z_index (null для legacy grid).

## 3. Спецификация рендеринга (веб + клиенты)

Единое правило для всех рендереров (Display.tsx, Windows app.js,
Android renderer.html):

- Если у слота заданы `x/y/width/height` (не null) → **абсолютное
  позиционирование**: элемент в контейнере-канвасе (position:relative)
  с `left:x%; top:y%; width:w%; height:h%; z-index:z_index;
  position:absolute`. Контент внутри (как сейчас: iframe/img/video/
  текст/html/виджеты) растягивается на 100% ширины/высоты элемента.
- Иначе (legacy grid, x/y null) → **сеточный фолбэк**: разметка по
  row/col + grid.cols/grid.rows (как сейчас).
- Канвас сохраняет aspect ratio по orientation (16:9 / 9:16) и
  масштабируется под контейнер; проценты адаптивны.
- Слой: z-index из z_index (перекрывание допустимо).

## 4. Спецификация редактора (admin/src/pages/PresetEditor.tsx + компоненты)

Канвас-редактор (WYSIWYG). Раскладка как в signage-редакторах:
- **Центр — канвас**: контейнер с aspect-ratio по orientation; элементы
  абсолютны (x/y/w/h %). Выделение (клик), drag (перемещение), resize
  (угловые маркеры). Сетка-подсказка/snap (опц.).
- **Левая панель — палитра элементов**: кнопки добавления каждого типа
  (text/image/video/url/html/clock/ticker/countdown/slideshow/menu).
  Клик/dblclick по пустому канвасу — быстрое добавление (опц.).
- **Правая панель — инспектор свойств** выбранного элемента:
  X/Y/W/H (числовые, %), Z-порядок (вперёд/назад/наверх/вниз),
  + контент/стиль по типу (переиспользовать SlotContentForm /
  WidgetSlotConfig — они уже есть).
- **Слои**: список элементов (z-порядок), выделение, перемещение вверх/
  вниз (опц. drag в списке).
- **Тулбар**: имя пресета, orientation toggle, snap toggle (опц.),
  undo/redo (опц.), «Сохранить», «Превью»/переключение канвас/превью.
- **Удаление**: выбранный элемент (кнопка/Delete).
- **Сохранение**: PATCH /presets/{id} со slots (x/y/w/h/z_index).
- **Конвертация grid→free при открытии**: если у пресета слоты с row/col
  (legacy, без x/y) — вычислить x/y/w/h из row/col + grid
  (x=col/cols*100, y=row/rows*100, w=100/cols, h=100/rows) и показать
  как free-form; при сохранении записать free-form.
- Drag/resize — на нативных pointer-событиках (без новых npm-зависимостей).
- Undo/redo, snap, copy/paste, templates — **опционально** (если успеют;
  не обязательно для v1).

## 5. Ограничения

- Обратная совместимость: legacy grid-пресеты должны рендериться
  (сеточный фолбэк) и редактироваться (конвертация при открытии).
- Без новых npm/pip зависимостей.
- Полные файлы без «...»; файл > 400 строк — разбить на модули.
- Пароли/секреты не литералом.
- Контракт API не ломать: существующие поля/эндпоинты работают;
  добавляются новые (x/y/w/h/z, optional row/col).

## 6. Тесты (backend)

- Миграция 0003 upgrade+downgrade на временной БД.
- Slot валидация: free-form (x/y/w/h) → 200; grid (row/col) → 200;
  пустой слот → 422; x>100 → 422; дубли (row,col) grid → 422;
  несколько free-form слотов (row/col null) в пресете → 200 (UNIQUE не
  мешает).
- PATCH preset с free-form слотами сохраняет x/y/w/h/z; GET возвращает их.
- Legacy grid-слот (row/col, без x/y) сохраняется/возвращается.
## Дополнительные функции редактора (v1.1.1)

- **Дублирование**: Ctrl+D или кнопка «Дублировать» в инспекторе — копия
  элемента со смещением +3%, новый id, верхний слой стека.
- **Выравнивание**: 6 кнопок в инспекторе — левый край / центр по X /
  правый край / верх / центр по Y / низ (`alignSlotToCanvas`, layout.ts).
- **Точная подгонка**: стрелки перемещают выбранный элемент на 1%
  (Shift — 5%). Хоткеи вынесены в `useEditorHotkeys.ts` (Ctrl+Z /
  Ctrl+Shift+Z / Ctrl+Y — undo/redo, Ctrl+D — дублировать,
  Delete/Backspace — удалить).
- **Экспорт/импорт JSON**: кнопки тулбара «Экспорт» (скачать файл
  пресета) и «Импорт» (загрузить в редактор; сохранение подтверждает
  пользователь) — `presetTransfer.ts`, формат {kind: kiosk-preset,
  version, name, orientation, grid, slots}.
- **«Просмотр»**: открывает веб-киоск с текущим пресетом
  (deep-link `/display?preset=<id>`).

// Хелперы free-form позиционирования элементов пресета
// (kiosk/docs/FEATURE-freeform-editor.md §1, §4). Все координаты —
// проценты (0–100) канваса.
import type { PresetGrid, Slot, SlotSavePayload, SlotType } from '../../types';
import { defaultSlotContent } from '../../utils/format';

/** Минимальный размер элемента, % канваса. */
export const MIN_SIZE = 5;
/** Шаг привязки к сетке (snap-to-grid), %. */
export const SNAP_STEP = 5;
/** Размер нового элемента при добавлении из палитры, % канваса. */
export const NEW_SLOT_SIZE = 30;

/** Типы слотов-виджетов: конфигурируются WidgetSlotConfig, не SlotContentForm. */
export const WIDGET_TYPES: SlotType[] = [
  'clock',
  'ticker',
  'countdown',
  'slideshow',
  'menu',
];

export type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

export interface GeometryPatch {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

/** Геометрия слота на начало жеста drag/resize. */
export interface StartGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** Округление значения к шагу snap-сетки. */
export function snapValue(value: number): number {
  return Math.round(value / SNAP_STEP) * SNAP_STEP;
}

/** Слот считается free-form, если заданы все четыре координаты. */
export function isFreeFormSlot(slot: {
  x?: number | null;
  y?: number | null;
  width?: number | null;
  height?: number | null;
}): boolean {
  return (
    slot.x != null && slot.y != null && slot.width != null && slot.height != null
  );
}

/**
 * Конвертация legacy grid-слота в free-form (FEATURE-freeform-editor.md §4):
 * x = col/cols*100, y = row/rows*100, w = 100/cols, h = 100/rows.
 */
export function gridSlotToFree(
  slot: { row?: number | null; col?: number | null },
  grid: PresetGrid,
): { x: number; y: number; width: number; height: number } {
  const cols = Math.max(1, grid.cols);
  const rows = Math.max(1, grid.rows);
  const row = slot.row ?? 0;
  const col = slot.col ?? 0;
  return {
    x: clamp((col / cols) * 100, 0, 100),
    y: clamp((row / rows) * 100, 0, 100),
    width: clamp(100 / cols, 0, 100),
    height: clamp(100 / rows, 0, 100),
  };
}

/**
 * Приведение слотов пресета к free-form-виду для редактирования:
 * legacy grid-слоты (row/col без x/y) конвертируются через gridSlotToFree;
 * значения clamp'ятся в 0–100; z_index нормализуется (уникальный, по порядку).
 */
export function normalizeSlotsForEditing(
  slots: Slot[],
  grid: PresetGrid,
): Slot[] {
  const converted = slots.map((slot, index) => {
    const base: Slot = { ...slot, z_index: slot.z_index ?? index };
    if (isFreeFormSlot(slot)) {
      return {
        ...base,
        x: clamp(slot.x as number, 0, 100),
        y: clamp(slot.y as number, 0, 100),
        width: clamp(slot.width as number, MIN_SIZE, 100),
        height: clamp(slot.height as number, MIN_SIZE, 100),
      };
    }
    return { ...base, ...gridSlotToFree(slot, grid) };
  });
  // Гарантируем уникальность z_index (иначе перестановка слоёв неоднозначна).
  const seen = new Set<number>();
  let duplicated = false;
  for (const slot of converted) {
    const z = slot.z_index ?? 0;
    if (seen.has(z)) {
      duplicated = true;
      break;
    }
    seen.add(z);
  }
  if (!duplicated) return converted;
  return converted.map((slot, index) => ({ ...slot, z_index: index }));
}

let newSlotCounter = 0;

/** Новый free-form слот в центре канваса (~NEW_SLOT_SIZE). */
export function createSlot(type: SlotType, zIndex: number): Slot {
  newSlotCounter += 1;
  const size = NEW_SLOT_SIZE;
  return {
    id: `new-${Date.now().toString(36)}-${newSlotCounter}`,
    row: null,
    col: null,
    x: (100 - size) / 2,
    y: (100 - size) / 2,
    width: size,
    height: size,
    z_index: zIndex,
    type,
    content: defaultSlotContent(type),
    order_idx: 0,
  };
}

/**
 * Перемещение (drag): delta в % канваса от позиции НАЧАЛА жеста,
 * clamp в границы канваса, опц. snap.
 */
export function applyMove(
  start: StartGeometry,
  dxPct: number,
  dyPct: number,
  snap: boolean,
): GeometryPatch {
  const width = clamp(start.width, MIN_SIZE, 100);
  const height = clamp(start.height, MIN_SIZE, 100);
  let x = clamp(start.x + dxPct, 0, 100 - width);
  let y = clamp(start.y + dyPct, 0, 100 - height);
  if (snap) {
    x = clamp(snapValue(x), 0, 100 - width);
    y = clamp(snapValue(y), 0, 100 - height);
  }
  return { x, y };
}

/**
 * Изменение размера угловым маркером: delta в % канваса от геометрии
 * НАЧАЛА жеста; мин. размер MIN_SIZE, макс. 100, элемент в границах.
 */
export function applyResize(
  start: StartGeometry,
  corner: ResizeCorner,
  dxPct: number,
  dyPct: number,
  snap: boolean,
): GeometryPatch {
  let x = start.x;
  let y = start.y;
  let width = start.width;
  let height = start.height;

  if (corner === 'se') {
    width += dxPct;
    height += dyPct;
  } else if (corner === 'sw') {
    x += dxPct;
    width -= dxPct;
    height += dyPct;
  } else if (corner === 'ne') {
    width += dxPct;
    y += dyPct;
    height -= dyPct;
  } else {
    // nw
    x += dxPct;
    y += dyPct;
    width -= dxPct;
    height -= dyPct;
  }

  if (snap) {
    const snappedWidth = snapValue(width);
    const snappedHeight = snapValue(height);
    // Противоположный угол должен остаться зафиксированным: после snap
    // пересчитываем x/y от фиксированного края к новому размеру, иначе
    // зафиксированный угол «уезжает» на шаг сетки (до 5%).
    if (corner === 'sw' || corner === 'nw') {
      x = start.x + start.width - snappedWidth;
    }
    if (corner === 'ne' || corner === 'nw') {
      y = start.y + start.height - snappedHeight;
    }
    width = snappedWidth;
    height = snappedHeight;
  }
  width = clamp(width, MIN_SIZE, 100);
  height = clamp(height, MIN_SIZE, 100);
  // Элемент не выходит за границы канваса.
  x = clamp(x, 0, 100 - width);
  y = clamp(y, 0, 100 - height);
  return { x, y, width, height };
}

export type AlignDirection =
  | 'left'
  | 'center-x'
  | 'right'
  | 'top'
  | 'center-y'
  | 'bottom';

/**
 * Выравнивание слота по краю/центру канваса (v1.1.1): возвращает патч
 * x/y (clampGeometryPatch на стороне вызывающего удержит в границах).
 */
export function alignSlotToCanvas(
  slot: Slot,
  direction: AlignDirection,
): GeometryPatch {
  const width = clamp(slot.width ?? 0, MIN_SIZE, 100);
  const height = clamp(slot.height ?? 0, MIN_SIZE, 100);
  const patch: GeometryPatch = {};
  if (direction === 'left') patch.x = 0;
  else if (direction === 'center-x') patch.x = (100 - width) / 2;
  else if (direction === 'right') patch.x = 100 - width;
  else if (direction === 'top') patch.y = 0;
  else if (direction === 'center-y') patch.y = (100 - height) / 2;
  else patch.y = 100 - height;
  return patch;
}

/** Патч геометрии из инспектора: clamp + удержание в границах канваса. */
export function clampGeometryPatch(
  slot: Slot,
  patch: GeometryPatch,
): GeometryPatch {
  const width = clamp(patch.width ?? slot.width ?? 0, MIN_SIZE, 100);
  const height = clamp(patch.height ?? slot.height ?? 0, MIN_SIZE, 100);
  const x = clamp(patch.x ?? slot.x ?? 0, 0, 100 - width);
  const y = clamp(patch.y ?? slot.y ?? 0, 0, 100 - height);
  return { x, y, width, height };
}

/** Слоты, упорядоченные по z_index: сверху списка — самый верхний слой. */
export function slotsByZDescending(slots: Slot[]): Slot[] {
  return [...slots].sort((a, b) => (b.z_index ?? 0) - (a.z_index ?? 0));
}

export type LayerAction = 'top' | 'bottom' | 'forward' | 'backward';

/**
 * Перемещение слоя: top/bottom — наверх/вниз стека, forward/backward —
 * на одну позицию к зрителю/от зрителя. z_index перенумеровываются
 * компактно (0 — самый нижний).
 */
export function reorderLayer(
  slots: Slot[],
  slotId: string,
  action: LayerAction,
): Slot[] {
  const ordered = slotsByZDescending(slots);
  const index = ordered.findIndex((s) => s.id === slotId);
  if (index < 0) return slots;
  const list = ordered.slice();
  const [item] = list.splice(index, 1);
  let target: number;
  if (action === 'top') target = 0;
  else if (action === 'bottom') target = list.length;
  else if (action === 'forward') target = Math.max(0, index - 1);
  else target = Math.min(list.length, index + 1);
  list.splice(target, 0, item);

  const total = list.length;
  const zById = new Map<string, number>();
  list.forEach((slot, i) => {
    if (slot.id != null) zById.set(slot.id, total - 1 - i);
  });
  return slots.map((slot) =>
    slot.id != null && zById.has(slot.id)
      ? { ...slot, z_index: zById.get(slot.id) as number }
      : slot,
  );
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Слот → элемент payload для PATCH /presets/{id} (free-form). */
export function slotToPayload(slot: Slot, orderIdx: number): SlotSavePayload {
  return {
    row: null,
    col: null,
    x: round2(clamp(slot.x ?? 0, 0, 100)),
    y: round2(clamp(slot.y ?? 0, 0, 100)),
    width: round2(clamp(slot.width ?? 0, MIN_SIZE, 100)),
    height: round2(clamp(slot.height ?? 0, MIN_SIZE, 100)),
    z_index: slot.z_index ?? 0,
    type: slot.type,
    content: slot.content,
    order_idx: orderIdx,
  };
}

// Состояние пресета со страницами и историей (FEATURE-pages.md, v1.2.0):
// массив PageDraft (имя, таймер автопереключения, слоты) + активная
// страница. Все операции со слотами ограничены активной страницей;
// операции над страницами (добавление/удаление/порядок/имя/таймер) —
// тоже с записью в историю undo/redo.
import { useCallback, useEffect, useState } from 'react';
import type {
  PageSaveInput,
  PresetDetail,
  PresetPage,
  Slot,
  SlotType,
} from '../../types';
import { useHistoryState } from './useHistoryState';
import {
  clamp,
  clampGeometryPatch,
  createSlot,
  normalizeSlotsForEditing,
  reorderLayer,
  slotToPayload,
} from './layout';
import type { GeometryPatch, LayerAction } from './layout';

/** Страница в редакторе (client-side id — для ключей React и истории). */
export interface PageDraft {
  id: string;
  name: string;
  duration_sec: number;
  slots: Slot[];
}

let draftCounter = 0;

function nextDraftId(): string {
  draftCounter += 1;
  return `page-${Date.now().toString(36)}-${draftCounter}`;
}

function toDraft(page: PresetPage, grid: { cols: number; rows: number }): PageDraft {
  return {
    id: page.id ?? nextDraftId(),
    name: page.name,
    duration_sec: page.duration_sec,
    slots: normalizeSlotsForEditing(page.slots ?? [], grid),
  };
}

export function usePresetPages(preset: PresetDetail | undefined) {
  const history = useHistoryState<PageDraft[]>([]);
  const pages = history.value;
  const [activeIndex, setActiveIndex] = useState(0);

  // Загрузка пресета: страницы → drafts (legacy grid-слоты конвертируются).
  // Дед-путь (пресет без страниц) — единственная страница из верхних slots.
  useEffect(() => {
    if (!preset) return;
    const grid = preset.grid ?? { cols: 1, rows: 1 };
    const loaded =
      preset.pages && preset.pages.length > 0
        ? preset.pages.map((page) => toDraft(page, grid))
        : [
            {
              id: nextDraftId(),
              name: 'Страница 1',
              duration_sec: 0,
              slots: normalizeSlotsForEditing(preset.slots ?? [], grid),
            },
          ];
    setActiveIndex(0);
    history.reset(loaded);
    // history.reset стабилен (useCallback без зависимостей).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  const active = pages[activeIndex] ?? pages[0];
  const activeSlots = active?.slots ?? [];

  // Операции со слотами ограничены активной страницей.
  const mapActive = useCallback(
    (fn: (slots: Slot[]) => Slot[]) => {
      history.set((prev) =>
        prev.map((page, index) =>
          index === activeIndex
            ? { ...page, slots: fn(page.slots) }
            : page,
        ),
      );
    },
    [history, activeIndex],
  );

  const addSlot = useCallback(
    (type: SlotType): string | null => {
      // Слот создаётся вне updater'а (идемпотентность при StrictMode).
      const slot = createSlot(type, 0);
      mapActive((prev) => {
        const maxZ = prev.reduce((max, s) => Math.max(max, s.z_index ?? 0), -1);
        return [...prev, { ...slot, z_index: maxZ + 1 }];
      });
      return slot.id ?? null;
    },
    [mapActive],
  );

  const deleteSlot = useCallback(
    (slotId: string) => {
      mapActive((prev) => prev.filter((s) => s.id !== slotId));
    },
    [mapActive],
  );

  // Геометрия из инспектора (с записью в историю).
  const patchGeometry = useCallback(
    (slotId: string, patch: GeometryPatch) => {
      mapActive((prev) =>
        prev.map((s) =>
          s.id === slotId ? { ...s, ...clampGeometryPatch(s, patch) } : s,
        ),
      );
    },
    [mapActive],
  );

  // Геометрия во время drag/resize (без истории: жест фиксируется один
  // раз через commit при начале жеста).
  const applyGestureGeometry = useCallback(
    (slotId: string, patch: GeometryPatch) => {
      history.setWithoutHistory((prev) =>
        prev.map((page, index) =>
          index === activeIndex
            ? {
                ...page,
                slots: page.slots.map((s) =>
                  s.id === slotId
                    ? { ...s, ...clampGeometryPatch(s, patch) }
                    : s,
                ),
              }
            : page,
        ),
      );
    },
    [history, activeIndex],
  );

  // Контент слота: БЕЗ записи в историю (как в v1.1.1) — каждое нажатие
  // клавиши в полях настройки не должно плодить шаги undo.
  const patchContent = useCallback(
    (slotId: string, patch: Record<string, unknown>) => {
      history.setWithoutHistory((prev) =>
        prev.map((page, index) =>
          index === activeIndex
            ? {
                ...page,
                slots: page.slots.map((s) =>
                  s.id === slotId
                    ? { ...s, content: { ...s.content, ...patch } }
                    : s,
                ),
              }
            : page,
        ),
      );
    },
    [history, activeIndex],
  );

  const layerAction = useCallback(
    (slotId: string, action: LayerAction) => {
      mapActive((prev) => reorderLayer(prev, slotId, action));
    },
    [mapActive],
  );

  // Дублирование (Ctrl+D): копия со смещением +3%, новый id, верхний слой.
  // Копия строится ВНЕ updater'а — возвращаемый id нужен сразу.
  const duplicateSlot = useCallback(
    (slotId: string): string | null => {
      const source = activeSlots.find((s) => s.id === slotId);
      if (!source) return null;
      const maxZ = activeSlots.reduce(
        (max, s) => Math.max(max, s.z_index ?? 0),
        -1,
      );
      const width = clamp(source.width ?? 30, 5, 100);
      const height = clamp(source.height ?? 30, 5, 100);
      const copy: Slot = {
        ...source,
        id: `dup-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e5)}`,
        x: clamp((source.x ?? 0) + 3, 0, 100 - width),
        y: clamp((source.y ?? 0) + 3, 0, 100 - height),
        z_index: maxZ + 1,
      };
      history.set((prev) =>
        prev.map((page, index) =>
          index === activeIndex
            ? { ...page, slots: [...page.slots, copy] }
            : page,
        ),
      );
      return copy.id ?? null;
    },
    [activeSlots, activeIndex, history],
  );

  // ---------- Операции над страницами ----------

  const addPage = useCallback(() => {
    const page: PageDraft = {
      id: nextDraftId(),
      name: `Страница ${pages.length + 1}`,
      duration_sec: 0,
      slots: [],
    };
    history.set((prev) => [...prev, page]);
    setActiveIndex(pages.length);
  }, [history, pages.length]);

  // Удаление страницы: последнюю удалить нельзя (пресет всегда >= 1 страницы).
  const removePage = useCallback(
    (index: number) => {
      if (pages.length <= 1) return;
      history.set((prev) => prev.filter((_, i) => i !== index));
      setActiveIndex((cur) => {
        if (cur === index) return Math.max(0, index - 1);
        return cur > index ? cur - 1 : cur;
      });
    },
    [history, pages.length],
  );

  const movePage = useCallback(
    (index: number, dir: -1 | 1) => {
      const target = index + dir;
      if (target < 0 || target >= pages.length) return;
      history.set((prev) => {
        const next = [...prev];
        const [item] = next.splice(index, 1);
        next.splice(target, 0, item);
        return next;
      });
      setActiveIndex((cur) => (cur === index ? target : cur));
    },
    [history, pages.length],
  );

  const renamePage = useCallback(
    (index: number, name: string) => {
      // Без записи в историю: каждое нажатие клавиши не создаёт шаг undo.
      history.setWithoutHistory((prev) =>
        prev.map((page, i) => (i === index ? { ...page, name } : page)),
      );
    },
    [history],
  );

  const setDuration = useCallback(
    (index: number, sec: number) => {
      const value = Math.max(0, Math.floor(Number(sec) || 0));
      history.set((prev) =>
        prev.map((page, i) =>
          i === index ? { ...page, duration_sec: value } : page,
        ),
      );
    },
    [history],
  );

  // Импорт из JSON: замена страниц импортированными (с очисткой истории).
  const importPages = useCallback(
    (
      items: { name: string; duration_sec: number; slots: Slot[] }[],
      grid: { cols: number; rows: number },
    ) => {
      const drafts: PageDraft[] =
        items.length > 0
          ? items.map((item) => ({
              id: nextDraftId(),
              name: item.name,
              duration_sec: item.duration_sec,
              slots: normalizeSlotsForEditing(item.slots ?? [], grid),
            }))
          : [
              {
                id: nextDraftId(),
                name: 'Страница 1',
                duration_sec: 0,
                slots: [],
              },
            ];
      setActiveIndex(0);
      history.reset(drafts);
    },
    [history],
  );

  // ---------- Payload сохранения (PATCH /presets/{id}) ----------

  const toSavePages = useCallback(
    (): PageSaveInput[] =>
      pages.map((page) => ({
        name: page.name.trim() || 'Безымянная страница',
        duration_sec: page.duration_sec,
        slots: page.slots.map((slot, index) => slotToPayload(slot, index)),
      })),
    [pages],
  );

  return {
    pages,
    activeIndex,
    activeSlots,
    setActiveIndex,
    addSlot,
    deleteSlot,
    patchGeometry,
    applyGestureGeometry,
    patchContent,
    layerAction,
    duplicateSlot,
    addPage,
    removePage,
    movePage,
    renamePage,
    setDuration,
    importPages,
    toSavePages,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    undo: history.undo,
    redo: history.redo,
    commit: history.commit,
  };
}

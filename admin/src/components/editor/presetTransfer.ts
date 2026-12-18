// Экспорт/импорт пресета в JSON (v1.1.1): резервные копии и перенос
// пресетов между серверами. Формат: {kind, version, name, orientation,
// grid, slots} — slots в свободной (free-form) геометрии редактирования.
import type { Orientation, PresetGrid, Slot } from '../../types';

export interface PresetExport {
  kind: 'kiosk-preset';
  version: 1;
  name: string;
  orientation: Orientation;
  grid: PresetGrid;
  slots: Slot[];
}

/** Сериализует состояние редактора в JSON и скачивает файлом. */
export function downloadPresetJson(
  name: string,
  orientation: Orientation,
  grid: PresetGrid,
  slots: Slot[],
): void {
  const payload: PresetExport = {
    kind: 'kiosk-preset',
    version: 1,
    name: name.trim() || 'Безымянный пресет',
    orientation,
    grid,
    slots,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safe =
    payload.name.replace(/[^\wА-Яа-яЁё\- ]/gi, '').trim() || 'preset';
  a.download = `${safe}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Разбор и валидация импортируемого файла; при ошибке — {ok:false}. */
export function parsePresetJson(
  text: string,
): { ok: true; data: PresetExport } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (_err) {
    return { ok: false, error: 'Файл не является корректным JSON' };
  }
  const obj = (parsed ?? {}) as Partial<PresetExport>;
  if (obj.kind !== 'kiosk-preset') {
    return { ok: false, error: 'Это не файл пресета Kiosk Manager' };
  }
  if (!Array.isArray(obj.slots)) {
    return { ok: false, error: 'В файле нет списка слотов (slots)' };
  }
  const orientation: Orientation =
    obj.orientation === 'portrait' ? 'portrait' : 'landscape';
  const grid: PresetGrid =
    obj.grid &&
    Number.isFinite(obj.grid.cols) &&
    Number.isFinite(obj.grid.rows)
      ? {
          cols: Math.max(1, Math.floor(obj.grid.cols)),
          rows: Math.max(1, Math.floor(obj.grid.rows)),
        }
      : { cols: 1, rows: 1 };
  return {
    ok: true,
    data: {
      kind: 'kiosk-preset',
      version: 1,
      name:
        typeof obj.name === 'string' && obj.name.trim()
          ? obj.name.trim()
          : 'Импортированный пресет',
      orientation,
      grid,
      slots: obj.slots as Slot[],
    },
  };
}

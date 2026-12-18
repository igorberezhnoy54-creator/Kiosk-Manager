// Экспорт/импорт пресета в JSON (v1.2.0; страницы — FEATURE-pages.md):
// резервные копии и перенос пресетов между серверами. Формат:
// {kind, version, name, orientation, grid, pages: [{name, duration_sec,
// slots}]}. Файлы старого формата (верхний slots без pages) принимаются
// и оборачиваются в единственную страницу «Страница 1».
import type { Orientation, PresetGrid, Slot } from '../../types';

export interface PresetExportPage {
  name: string;
  duration_sec: number;
  slots: Slot[];
}

export interface PresetExport {
  kind: 'kiosk-preset';
  version: number;
  name: string;
  orientation: Orientation;
  grid: PresetGrid;
  pages: PresetExportPage[];
}

/** Сериализует состояние редактора (страницы) в JSON и скачивает файлом. */
export function downloadPresetJson(
  name: string,
  orientation: Orientation,
  grid: PresetGrid,
  pages: PresetExportPage[],
): void {
  const payload: PresetExport = {
    kind: 'kiosk-preset',
    version: 2,
    name: name.trim() || 'Безымянный пресет',
    orientation,
    grid,
    pages,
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

function normalizeGrid(value: unknown): PresetGrid {
  if (
    value &&
    typeof value === 'object' &&
    Number.isFinite((value as PresetGrid).cols) &&
    Number.isFinite((value as PresetGrid).rows)
  ) {
    const grid = value as PresetGrid;
    return {
      cols: Math.max(1, Math.floor(grid.cols)),
      rows: Math.max(1, Math.floor(grid.rows)),
    };
  }
  return { cols: 1, rows: 1 };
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
  const obj = (parsed ?? {}) as Record<string, unknown>;
  if (obj.kind !== 'kiosk-preset') {
    return { ok: false, error: 'Это не файл пресета Kiosk Manager' };
  }

  // Страницы: новый формат (pages) или легаси (верхний slots).
  let pages: PresetExportPage[] = [];
  if (Array.isArray(obj.pages) && obj.pages.length > 0) {
    pages = (obj.pages as Record<string, unknown>[])
      .filter((page) => page && typeof page === 'object')
      .map((page, index) => ({
        name:
          typeof page.name === 'string' && page.name.trim()
            ? page.name.trim()
            : `Страница ${index + 1}`,
        duration_sec: Math.max(0, Math.floor(Number(page.duration_sec) || 0)),
        slots: Array.isArray(page.slots) ? (page.slots as Slot[]) : [],
      }));
  } else if (Array.isArray(obj.slots) && obj.slots.length > 0) {
    pages = [
      {
        name: 'Страница 1',
        duration_sec: 0,
        slots: obj.slots as Slot[],
      },
    ];
  } else {
    return { ok: false, error: 'В файле нет страниц (slots)' };
  }

  const orientation: Orientation =
    obj.orientation === 'portrait' ? 'portrait' : 'landscape';
  return {
    ok: true,
    data: {
      kind: 'kiosk-preset',
      version: 2,
      name:
        typeof obj.name === 'string' && obj.name.trim()
          ? obj.name.trim()
          : 'Импортированный пресет',
      orientation,
      grid: normalizeGrid(obj.grid),
      pages,
    },
  };
}

import type { Orientation, Slot, SlotType, UserRole } from '../types';

export const ORIENTATION_LABEL: Record<Orientation, string> = {
  landscape: 'Ландшафт',
  portrait: 'Портрет',
};

// Роли пользователей (FEATURE-users-dashboard §1): подписи и цвета тегов.
// admin=blue, viewer=default, display=green.
export const USER_ROLE_LABEL: Record<UserRole, string> = {
  admin: 'Администратор',
  viewer: 'Наблюдатель',
  display: 'Вьюер',
};

export const USER_ROLE_TAG_COLOR: Record<UserRole, string> = {
  admin: 'blue',
  viewer: 'default',
  display: 'green',
};

export const SLOT_TYPE_LABEL: Record<SlotType, string> = {
  url: 'URL',
  image: 'Изображение',
  video: 'Видео',
  text: 'Текст',
  html: 'HTML',
  clock: 'Часы',
  ticker: 'Бегущая строка',
  countdown: 'Обратный отсчёт',
  slideshow: 'Слайд-шоу',
  menu: 'Меню столовой',
  button: 'Кнопка',
  form: 'Форма',
};

export interface GridOption {
  label: string;
  value: string;
  cols: number;
  rows: number;
}

export const GRID_OPTIONS: GridOption[] = [
  { label: '1×1', value: '1x1', cols: 1, rows: 1 },
  { label: '2×1', value: '2x1', cols: 2, rows: 1 },
  { label: '2×2', value: '2x2', cols: 2, rows: 2 },
  { label: '3×2', value: '3x2', cols: 3, rows: 2 },
  { label: '1×3', value: '1x3', cols: 1, rows: 3 },
];

export function gridToKey(grid: { cols: number; rows: number }): string {
  return `${grid.cols}x${grid.rows}`;
}

export function keyToGrid(key: string): { cols: number; rows: number } {
  const option = GRID_OPTIONS.find((o) => o.value === key);
  return option ? { cols: option.cols, rows: option.rows } : { cols: 1, rows: 1 };
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ru-RU');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function defaultSlotContent(type: SlotType): Record<string, unknown> {
  switch (type) {
    case 'url':
      return { url: '' };
    case 'image':
      return { media_id: '' };
    case 'video':
      return { media_id: '', loop: true, mute: true };
    case 'text':
      return { text: '', size: 'md', align: 'center' };
    case 'html':
      return { html: '' };
    case 'clock':
      return { format: '24h', show_seconds: false, show_date: true };
    case 'ticker':
      return { texts: [''], speed: 20 };
    case 'countdown':
      return { target: '', label: '', finished_text: 'Время вышло!' };
    case 'slideshow':
      return { media_ids: [], interval_sec: 5 };
    case 'menu':
      return { category: null, show_images: true, columns: 2 };
    case 'button':
      return {
        text: '',
        action_type: 'open_url',
        url: '',
        preset_id: null,
        style: {},
      };
    case 'form':
      return {
        form_id:
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : String(Date.now()),
        title: '',
        fields: [],
        submit_text: 'Отправить',
        success_text: 'Спасибо! Ваш ответ сохранён.',
      };
    default:
      return {};
  }
}

function shortId(value: unknown): string {
  const id = String(value ?? '');
  return id ? `${id.slice(0, 8)}…` : '—';
}

export function slotSummary(slot: Slot): string {
  const content = slot.content;
  switch (slot.type) {
    case 'url':
      return String(content.url ?? '');
    case 'image':
      return `медиа ${shortId(content.media_id)}`;
    case 'video':
      return `видео ${shortId(content.media_id)}`;
    case 'text':
      return String(content.text ?? '');
    case 'html':
      return 'HTML-код';
    case 'clock':
      return 'Часы / дата';
    case 'ticker':
      return 'Бегущая строка';
    case 'countdown':
      return 'Обратный отсчёт';
    case 'slideshow': {
      const ids = content.media_ids;
      const n = Array.isArray(ids) ? ids.length : 0;
      return `Слайд-шоу (${n})`;
    }
    case 'menu':
      return 'Меню столовой';
    case 'button': {
      const text = String(content.text ?? '').trim();
      return text ? `Кнопка: ${text}` : 'Кнопка без надписи';
    }
    case 'form': {
      const fieldCount = Array.isArray(content.fields)
        ? content.fields.length
        : 0;
      const title = String(content.title ?? '').trim();
      return title
        ? `Форма: ${title} (${fieldCount})`
        : `Форма (${fieldCount} полей)`;
    }
    default:
      return '';
  }
}

export function apiErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const response = (error as { response?: { data?: { detail?: unknown } } }).response;
    const detail = response?.data?.detail;
    if (typeof detail === 'string' && detail) return detail;
    // Ошибки users/stats приходят как detail = { detail, code }
    // (контракт FEATURE-users-dashboard §1) — достаём вложенное сообщение.
    if (typeof detail === 'object' && detail !== null) {
      const nested = (detail as { detail?: unknown }).detail;
      if (typeof nested === 'string' && nested) return nested;
    }
  }
  if (error instanceof Error) return error.message;
  return 'Непредвиденная ошибка';
}

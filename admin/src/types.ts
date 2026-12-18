// Общие типы данных админки (см. kiosk/docs/DATA_MODEL.md и kiosk/docs/API.md).

export interface AuthUser {
  id: string;
  username: string;
  role: string;
}

export interface LoginResponse {
  access: string;
  refresh: string;
  user: AuthUser;
}

export type KioskType = 'windows' | 'android';

export interface Kiosk {
  id: string;
  name: string;
  type: KioskType;
  serial: string | null;
  // У нового киоска токен ещё не генерировался — бэкенд отдаёт null.
  api_token: string | null;
  preset_id: string | null;
  last_seen_at: string | null;
  is_online: boolean;
  created_at: string;
}

export type Orientation = 'landscape' | 'portrait';

export interface PresetGrid {
  cols: number;
  rows: number;
}

export interface Preset {
  id: string;
  name: string;
  description: string | null;
  orientation: Orientation;
  grid: PresetGrid;
  created_at: string;
  updated_at: string;
}

export type SlotType =
  | 'url'
  | 'image'
  | 'video'
  | 'text'
  | 'html'
  // Виджеты (см. docs/FEATURE-widgets-menu.md):
  | 'clock'
  | 'ticker'
  | 'countdown'
  | 'slideshow'
  | 'menu'
  // Интерактивные экраны (docs/FEATURE-interactive-screens.md):
  | 'button'
  | 'form';

// Кликабельный элемент — кнопка (FEATURE-interactive-screens §1).
export interface ButtonStyle {
  bg?: string;
  color?: string;
  radius?: number;
  font_size?: number;
}

export interface ButtonContent {
  text: string;
  action_type: 'open_url' | 'goto_preset' | 'goto_page';
  url?: string;
  preset_id?: string | null;
  // Цель goto_page (FEATURE-pages.md): 'next' — следующая страница (с
  // последней возврат к первой) или номер страницы (0-based).
  page?: 'next' | number;
  style?: ButtonStyle;
}

// Поле формы (FEATURE-interactive-screens §3).
export type FormFieldType = 'text' | 'textarea' | 'rating' | 'choice';

export interface FormField {
  id: string;
  type: FormFieldType;
  label: string;
  required?: boolean;
  options?: string[] | null; // только для choice
}

export interface FormContent {
  form_id: string;
  title: string;
  fields: FormField[];
  submit_text?: string;
  success_text?: string;
}

// Ответ формы (GET /api/forms/submissions).
export interface FormFieldDef {
  id: string;
  label: string;
  type: string;
}

export interface FormDef {
  title: string;
  fields: FormFieldDef[];
}

export interface FormSubmissionsResponse {
  items: FormSubmission[];
  forms: Record<string, FormDef>;
}

export interface ClientDownload {
  platform: string;
  label: string;
  version: string;
  filename: string;
  kind: string;
  size: number;
  notes: string;
}

export interface ClientListResponse {
  clients: ClientDownload[];
}

export interface FormSubmission {
  id: string;
  form_id: string;
  preset_id: string | null;
  preset_name?: string | null;
  data: Record<string, unknown>;
  created_at: string;
}

// Содержимое виджет-слотов (content). Все поля опциональны, если не
// указаны в контракте как обязательные; значения по умолчанию применяются
// на стороне рендера.
export interface ClockContent {
  format?: '24h' | '12h';
  show_seconds?: boolean;
  show_date?: boolean;
}

export interface TickerContent {
  texts: string[];
  speed?: number;
}

export interface CountdownContent {
  target: string;
  label?: string;
  finished_text?: string;
}

export interface SlideshowContent {
  media_ids: string[];
  interval_sec?: number;
}

export interface MenuSlotContent {
  category?: string | null;
  show_images?: boolean;
  columns?: number;
}

export interface Slot {
  id?: string;
  // Legacy grid-позиция; для free-form слотов row/col = null (см.
  // kiosk/docs/FEATURE-freeform-editor.md §1).
  row?: number | null;
  col?: number | null;
  // Free-form позиционирование: проценты (0–100) канваса.
  x?: number | null;
  y?: number | null;
  width?: number | null;
  height?: number | null;
  // Порядок слоя: больше = выше (FEATURE-freeform-editor.md §1).
  z_index?: number;
  type: SlotType;
  content: Record<string, unknown>;
  order_idx?: number;
}

// Страница пресета (FEATURE-pages.md): самостоятельный экран со своими
// слотами и таймером автопереключения (duration_sec, сек.; 0 — выкл).
export interface PresetPage {
  id: string | null;
  name: string;
  duration_sec: number;
  position: number;
  slots: Slot[];
}

// Страница в payload сохранения (PATCH /api/presets/{id}).
export interface PageSaveInput {
  name: string;
  duration_sec: number;
  slots: SlotSavePayload[];
}

export interface PresetDetail extends Preset {
  slots: Slot[];
  pages: PresetPage[];
}

export interface SlotSavePayload {
  // Free-form слоты сохраняются с row/col = null (grid-позиция не
  // используется); поля оставлены в payload для совместимости схемы.
  row: number | null;
  col: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
  z_index: number;
  type: SlotType;
  content: Record<string, unknown>;
  order_idx: number;
}

export interface MediaItem {
  id: string;
  filename: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  url?: string;
  created_at: string;
}

// Блюдо меню столовой (см. docs/FEATURE-widgets-menu.md §3).
export interface MenuItem {
  id: string;
  category: string;
  name: string;
  description: string | null;
  price: number;
  is_available: boolean;
  show_price: boolean;
  position: number;
  image_media_id: string | null;
  image_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface MenuItemPayload {
  category: string;
  name: string;
  description?: string | null;
  price: number;
  is_available?: boolean;
  show_price?: boolean;
  position?: number;
  image_media_id?: string | null;
}

export interface KioskEvent {
  id: number;
  kiosk_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
}

// --- Управление пользователями и дашборд ---
// (kiosk/docs/FEATURE-users-dashboard.md)

/** Роль пользователя: admin (полный доступ), viewer (чтение админки),
 * display (только веб-вьюер контента). */
export type UserRole = 'admin' | 'viewer' | 'display';

/** Пользователь без пароля (GET /api/users; password_hash не отдаётся). */
export interface User {
  id: string;
  username: string;
  role: UserRole;
  created_at: string;
}

/** Тело POST /api/users: username уникален, password >= 6 символов. */
export interface UserCreate {
  username: string;
  password: string;
  role: UserRole;
}

/** Тело PATCH /api/users/{id}: хотя бы одно поле. */
export interface UserUpdate {
  role?: UserRole;
  password?: string;
}

/** Киоски в сводке дашборда: online — last_seen_at > now() - 90с. */
export interface KioskStats {
  total: number;
  online: number;
}

/** Событие из recent_events дашборда (kiosk_name null, если киоск удалён). */
export interface RecentEvent {
  id: number;
  kiosk_id: string | null;
  event_type: string;
  kiosk_name: string | null;
  created_at: string;
}

/** Полный ответ GET /api/stats (admin + viewer). */
export interface Stats {
  kiosks: KioskStats;
  presets: number;
  menu_items: number;
  media: number;
  users: number;
  form_submissions: number;
  templates: number;
  events_24h: number;
  errors_24h: number;
  recent_events: RecentEvent[];
}

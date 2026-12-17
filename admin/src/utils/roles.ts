// Роли пользователей и домашние редиректы
// (kiosk/docs/FEATURE-users-dashboard.md §2: лендинг /dashboard для
// admin/viewer, /display для display).
// Вынесено из App.tsx, чтобы Login и App использовали одну логику и не
// импортировали друг друга (циклический импорт App ↔ Login).

export const DISPLAY_ROLE = 'display';

/** Куда редиректить аутентифицированного пользователя по роли. */
export function homePathFor(role: string | undefined): string {
  return role === DISPLAY_ROLE ? '/display' : '/dashboard';
}

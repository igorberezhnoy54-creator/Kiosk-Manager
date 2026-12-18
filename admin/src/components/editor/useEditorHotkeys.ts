// Горячие клавиши редактора пресетов (v1.1.1): Ctrl+Z / Ctrl+Shift+Z /
// Ctrl+Y — undo/redo, Ctrl+D — дублировать выбранный элемент,
// Delete/Backspace — удалить, стрелки — точная подгонка позиции
// (Shift — шаг 5%, иначе 1%). Игнорируются, когда фокус в поле ввода.
import { useEffect } from 'react';
import type { Slot } from '../../types';
import type { HistoryApi } from './useHistoryState';

interface EditorHotkeys {
  history: HistoryApi<Slot[]>;
  selectedId: string | null;
  onDelete: (slotId: string) => void;
  onDuplicate: (slotId: string) => void;
  onNudge: (dx: number, dy: number) => void;
}

const NUDGE_KEYS = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'];

export function useEditorHotkeys({
  history,
  selectedId,
  onDelete,
  onDuplicate,
  onNudge,
}: EditorHotkeys): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'z') {
        event.preventDefault();
        if (event.shiftKey) history.redo();
        else history.undo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === 'y') {
        event.preventDefault();
        history.redo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === 'd') {
        event.preventDefault();
        if (selectedId) onDuplicate(selectedId);
        return;
      }
      if (selectedId && NUDGE_KEYS.includes(key)) {
        event.preventDefault();
        const step = event.shiftKey ? 5 : 1;
        const dx =
          key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
        const dy =
          key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
        onNudge(dx, dy);
        return;
      }
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId) {
        event.preventDefault();
        onDelete(selectedId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [history, selectedId, onDelete, onDuplicate, onNudge]);
}

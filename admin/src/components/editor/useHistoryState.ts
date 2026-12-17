// Состояние слотов пресета с историей undo/redo (стеки past/future).
// Опциональная возможность free-form-редактора (FEATURE-freeform-editor.md §4).
import { useCallback, useState } from 'react';

const MAX_HISTORY = 50;

interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

export interface HistoryApi<T> {
  value: T;
  /** Изменение с записью в историю (undo вернёт предыдущее состояние). */
  set: (updater: (prev: T) => T) => void;
  /** Изменение БЕЗ записи в историю (перемещения во время drag/resize). */
  setWithoutHistory: (updater: (prev: T) => T) => void;
  /** Зафиксировать текущее состояние в истории (начало жеста drag/resize). */
  commit: () => void;
  /** Полная замена состояния с очисткой истории (загрузка пресета). */
  reset: (value: T) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
}

export function useHistoryState<T>(initial: T): HistoryApi<T> {
  const [state, setState] = useState<HistoryState<T>>({
    past: [],
    present: initial,
    future: [],
  });

  const set = useCallback((updater: (prev: T) => T) => {
    setState((prev) => {
      const next = updater(prev.present);
      if (next === prev.present) return prev;
      return {
        past: [...prev.past.slice(-(MAX_HISTORY - 1)), prev.present],
        present: next,
        future: [],
      };
    });
  }, []);

  const setWithoutHistory = useCallback((updater: (prev: T) => T) => {
    setState((prev) => {
      const next = updater(prev.present);
      return next === prev.present ? prev : { ...prev, present: next };
    });
  }, []);

  const commit = useCallback(() => {
    setState((prev) => ({
      past: [...prev.past.slice(-(MAX_HISTORY - 1)), prev.present],
      present: prev.present,
      future: [],
    }));
  }, []);

  const reset = useCallback((value: T) => {
    setState({ past: [], present: value, future: [] });
  }, []);

  const undo = useCallback(() => {
    setState((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future].slice(0, MAX_HISTORY),
      };
    });
  }, []);

  const redo = useCallback(() => {
    setState((prev) => {
      if (prev.future.length === 0) return prev;
      const [next, ...rest] = prev.future;
      return {
        past: [...prev.past.slice(-(MAX_HISTORY - 1)), prev.present],
        present: next,
        future: rest,
      };
    });
  }, []);

  return {
    value: state.present,
    set,
    setWithoutHistory,
    commit,
    reset,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
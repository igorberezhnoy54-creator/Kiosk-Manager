// Ротация страниц веб-киоска (FEATURE-pages.md, v1.2.0): индекс активной
// страницы, таймер автопереключения (duration_sec текущей страницы),
// переходы с циклом с последней на первую. Таймер стартует при входе на
// страницу и сбрасывается при уходе/смене страницы. Зависимости таймера —
// примитивы (duration/count), поэтому 20-секундный опрос не сбрасывает
// таймер при пересоздании объекта payload.
import { useCallback, useEffect, useRef, useState } from 'react';

export interface RotatablePage {
  duration_sec?: number;
}

export interface PageRotationApi {
  pageIndex: number;
  // Переход: 'next' — следующая страница (с последняя — возврат к первой),
  // или конкретный номер (циклический).
  gotoPage: (target: 'next' | number) => void;
  next: () => void;
}

export function usePageRotation(
  pages: RotatablePage[],
  enabled: boolean,
  resetKey: unknown,
): PageRotationApi {
  const [pageIndex, setPageIndex] = useState(0);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const gotoPage = useCallback(
    (target: 'next' | number) => {
      if (pages.length === 0) return;
      // Сброс таймера при ручном переходе: отсчёт новой страницы начинается
      // с момента входа на неё.
      clearTimer();
      setPageIndex((cur) =>
        target === 'next'
          ? (cur + 1) % pages.length
          : ((target % pages.length) + pages.length) % pages.length,
      );
    },
    [pages.length, clearTimer],
  );

  const next = useCallback(() => gotoPage('next'), [gotoPage]);

  // Сброс на первую страницу при смене пресета.
  useEffect(() => {
    clearTimer();
    setPageIndex(0);
  }, [resetKey, clearTimer]);

  // Таймер автопереключения: стартует при входе на страницу
  // (duration_sec > 0 и страниц больше одной), гасится при смене страницы
  // и размонтировании.
  const duration = pages[pageIndex]?.duration_sec ?? 0;
  const count = pages.length;
  useEffect(() => {
    clearTimer();
    if (!enabled || count <= 1 || duration <= 0) return undefined;
    timerRef.current = window.setTimeout(() => {
      setPageIndex((cur) => (cur + 1) % count);
    }, duration * 1000);
    return clearTimer;
  }, [duration, count, pageIndex, enabled, clearTimer]);

  return { pageIndex, gotoPage, next };
}

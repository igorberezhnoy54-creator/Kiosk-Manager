// Хук: размер канваса с сохранением aspect ratio по ориентации, вписанного
// в контейнер-сцену (ResizeObserver). Используется редактором пресетов и
// веб-вьюером (Display). Координаты элементов — проценты канваса, поэтому
// масштаб канваса не влияет на данные.
//
// ВАЖНО: ref — callback-ref + состояние узла. В Display.tsx сцена монтируется
// условно (только в freeform-режиме, после загрузки payload), поэтому узел
// появляется ПОЗЖЕ initial-mount. Наивно useEffect с [orientation] не
// перезапустился бы при появлении узла → ResizeObserver не завёлся бы →
// size остался бы {0,0} и канвас схлопнулся бы в чёрный экран. Здесь эффект
// зависит от [element, orientation]: наблюдатель заводится по факту
// монтирования узла.
import { useCallback, useEffect, useState } from 'react';
import type { Orientation } from '../types';

export const ORIENTATION_ASPECT: Record<Orientation, number> = {
  landscape: 16 / 9,
  portrait: 9 / 16,
};

export interface CanvasSize {
  width: number;
  height: number;
}

export function useFitCanvas(orientation: Orientation) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const [size, setSize] = useState<CanvasSize>({ width: 0, height: 0 });

  // Callback-ref: React вызывает его с узлом при монтировании и с null при
  // размонтировании; идентичность стабильна (useCallback []), поэтому
  // setElement срабатывает только на mount/unmount (без лишних рендеров).
  const ref = useCallback((node: HTMLDivElement | null) => {
    setElement(node);
  }, []);

  useEffect(() => {
    if (!element) return undefined;

    const update = () => {
      const rect = element.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const aspect = ORIENTATION_ASPECT[orientation];
      let width = rect.width;
      let height = width / aspect;
      if (height > rect.height) {
        height = rect.height;
        width = height * aspect;
      }
      setSize((prev) => {
        const next = {
          width: Math.round(width),
          height: Math.round(height),
        };
        return prev.width === next.width && prev.height === next.height
          ? prev
          : next;
      });
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, orientation]);

  return { ref, size };
}

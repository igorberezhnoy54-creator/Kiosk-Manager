// WYSIWYG-канвас редактора пресетов (FEATURE-freeform-editor.md §4).
// Контейнер с aspect-ratio по ориентации; элементы абсолютны (проценты).
// Drag (перемещение) и resize (угловые маркеры) — на нативных pointer-
// событиях с setPointerCapture, без внешних библиотек.
import { useMemo, useRef } from 'react';
import type { Orientation, Slot } from '../../types';
import { useFitCanvas } from '../../utils/useFitCanvas';
import CanvasElement from './CanvasElement';
import { applyMove, applyResize } from './layout';
import type { GeometryPatch, ResizeCorner } from './layout';

interface EditorCanvasProps {
  slots: Slot[];
  orientation: Orientation;
  snap: boolean;
  selectedId: string | null;
  resolveMediaUrl: (mediaId: unknown) => string | undefined;
  slideshowMedia: { id: string; url: string }[];
  onSelect: (id: string | null) => void;
  /** Зафиксировать состояние в истории undo (начало жеста). */
  onGestureStart: () => void;
  onSlotGeometry: (slotId: string, patch: GeometryPatch) => void;
}

interface DragSession {
  pointerId: number;
  mode: 'move' | 'resize';
  slotId: string;
  corner: ResizeCorner;
  startClientX: number;
  startClientY: number;
  canvasWidth: number;
  canvasHeight: number;
  /** Состояние слота на начало жеста. */
  start: { x: number; y: number; width: number; height: number };
  /** История пишется один раз — при первом реальном сдвиге. */
  committed: boolean;
}

export default function EditorCanvas({
  slots,
  orientation,
  snap,
  selectedId,
  resolveMediaUrl,
  slideshowMedia,
  onSelect,
  onGestureStart,
  onSlotGeometry,
}: EditorCanvasProps) {
  const { ref: stageRef, size } = useFitCanvas(orientation);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const target = event.target as HTMLElement;
    const handleElement = target.closest('[data-resize-corner]');
    const elementElement = target.closest('[data-element-id]');

    if (!elementElement) {
      // Клик по пустому канвасу — снять выделение.
      onSelect(null);
      return;
    }
    const slotId = elementElement.getAttribute('data-element-id');
    const slot = slots.find((s) => s.id === slotId);
    if (!slotId || !slot) return;

    event.preventDefault();
    onSelect(slotId);

    const rect = canvas.getBoundingClientRect();
    const corner = (handleElement?.getAttribute('data-resize-corner') ??
      'se') as ResizeCorner;
    dragRef.current = {
      pointerId: event.pointerId,
      mode: handleElement ? 'resize' : 'move',
      slotId,
      corner,
      startClientX: event.clientX,
      startClientY: event.clientY,
      canvasWidth: rect.width || 1,
      canvasHeight: rect.height || 1,
      start: {
        x: slot.x ?? 0,
        y: slot.y ?? 0,
        width: slot.width ?? 0,
        height: slot.height ?? 0,
      },
      committed: false,
    };
    canvas.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;

    const dxPct = ((event.clientX - drag.startClientX) / drag.canvasWidth) * 100;
    const dyPct =
      ((event.clientY - drag.startClientY) / drag.canvasHeight) * 100;

    // История: одна запись на жест — при первом сдвиге.
    if (!drag.committed) {
      drag.committed = true;
      onGestureStart();
    }

    const patch =
      drag.mode === 'move'
        ? applyMove(drag.start, dxPct, dyPct, snap)
        : applyResize(drag.start, drag.corner, dxPct, dyPct, snap);
    onSlotGeometry(drag.slotId, patch);
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    dragRef.current = null;
    if (canvasRef.current?.hasPointerCapture(event.pointerId)) {
      canvasRef.current.releasePointerCapture(event.pointerId);
    }
  };

  // Порядок отрисовки: снизу вверх по z_index (z-index дублируется в style).
  const ordered = useMemo(
    () => [...slots].sort((a, b) => (a.z_index ?? 0) - (b.z_index ?? 0)),
    [slots],
  );

  return (
    <div className="editor-stage" ref={stageRef}>
      <div
        ref={canvasRef}
        className={snap ? 'editor-canvas editor-canvas-snap' : 'editor-canvas'}
        style={{
          width: size.width > 0 ? size.width : undefined,
          height: size.height > 0 ? size.height : undefined,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {ordered.map((slot) => (
          <CanvasElement
            key={slot.id}
            slot={slot}
            selected={slot.id === selectedId}
            resolveMediaUrl={resolveMediaUrl}
            slideshowMedia={slideshowMedia}
          />
        ))}
      </div>
    </div>
  );
}

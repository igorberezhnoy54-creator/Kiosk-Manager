// Элемент на WYSIWYG-канвасе редактора: абсолютное позиционирование в
// процентах канваса (left/top/width/height), z-index из z_index, маркеры
// resize по углам при выделении. Контент рендерит SlotRenderer — тот же
// рендер, что и в веб-вьюере (WYSIWYG).
import type { CSSProperties } from 'react';
import type { Slot } from '../../types';
import SlotRenderer from '../SlotRenderer';

const RESIZE_CORNERS = ['nw', 'ne', 'sw', 'se'] as const;

interface CanvasElementProps {
  slot: Slot;
  selected: boolean;
  resolveMediaUrl: (mediaId: unknown) => string | undefined;
  slideshowMedia: { id: string; url: string }[];
}

export default function CanvasElement({
  slot,
  selected,
  resolveMediaUrl,
  slideshowMedia,
}: CanvasElementProps) {
  const style: CSSProperties = {
    left: `${slot.x ?? 0}%`,
    top: `${slot.y ?? 0}%`,
    width: `${slot.width ?? 100}%`,
    height: `${slot.height ?? 100}%`,
    zIndex: slot.z_index ?? 0,
  };

  return (
    <div
      className={
        selected ? 'editor-element editor-element-selected' : 'editor-element'
      }
      data-element-id={slot.id ?? ''}
      style={style}
    >
      <SlotRenderer
        slot={slot}
        resolveMediaUrl={resolveMediaUrl}
        slideshowMedia={slideshowMedia}
      />
      {selected &&
        RESIZE_CORNERS.map((corner) => (
          <div
            key={corner}
            className={`resize-handle resize-handle-${corner}`}
            data-resize-corner={corner}
          />
        ))}
    </div>
  );
}
import type { Slot } from '../types';
import { SLOT_TYPE_LABEL } from '../utils/format';

const TEXT_SIZE: Record<string, string> = {
  xl: '2rem',
  lg: '1.5rem',
  md: '1.1rem',
  sm: '0.85rem',
};

interface SlotPreviewProps {
  slot: Slot | null;
  resolveMediaUrl: (mediaId: string) => string | undefined;
}

export default function SlotPreview({ slot, resolveMediaUrl }: SlotPreviewProps) {
  if (!slot) {
    return <div className="preview-slot preview-slot-empty">Пусто</div>;
  }

  const content = slot.content;

  switch (slot.type) {
    case 'url': {
      const url = String(content.url ?? '');
      return url ? (
        <iframe className="preview-media" src={url} title="URL" sandbox="" />
      ) : (
        <div className="preview-slot preview-slot-empty">URL не задан</div>
      );
    }
    case 'image': {
      const mediaId = String(content.media_id ?? '');
      const url = mediaId ? resolveMediaUrl(mediaId) : undefined;
      return url ? (
        <img className="preview-media" src={url} alt="" />
      ) : (
        <div className="preview-slot preview-slot-empty">Нет изображения</div>
      );
    }
    case 'video': {
      const mediaId = String(content.media_id ?? '');
      const url = mediaId ? resolveMediaUrl(mediaId) : undefined;
      return url ? (
        <video
          className="preview-media"
          src={url}
          autoPlay
          muted={content.mute !== false}
          loop={content.loop !== false}
          playsInline
        />
      ) : (
        <div className="preview-slot preview-slot-empty">Нет видео</div>
      );
    }
    case 'text': {
      const size = TEXT_SIZE[String(content.size ?? 'md')] ?? TEXT_SIZE.md;
      const align = String(content.align ?? 'center');
      return (
        <div
          className="preview-text"
          style={{
            fontSize: size,
            textAlign: align as 'left' | 'center' | 'right',
          }}
        >
          {String(content.text ?? '')}
        </div>
      );
    }
    case 'html':
      return (
        <iframe
          className="preview-media"
          srcDoc={String(content.html ?? '')}
          title="HTML"
          sandbox=""
        />
      );
    default: {
      // Виджетные типы (clock/ticker/countdown/slideshow/menu) —
      // валидные типы слотов (FEATURE-widgets-menu.md §1), а не
      // неизвестные: показываем название типа. Фолбэк «Неизвестный
      // тип» остаётся для непредвиденных значений из API.
      const label = SLOT_TYPE_LABEL[slot.type] ?? 'Неизвестный тип';
      return (
        <div className="preview-slot preview-slot-empty">{label}</div>
      );
    }
  }
}
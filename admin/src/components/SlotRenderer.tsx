// Единый рендер содержимого слота: используется веб-вьюером (Display.tsx)
// и WYSIWYG-канвасом редактора пресетов, чтобы превью редактора совпадало
// с итоговым экраном. Контракт типов контента — FEATURE-widgets-menu.md,
// интерактивные элементы (button/form) — FEATURE-interactive-screens.md,
// базовые типы — SPEC/02.
import type {
  ButtonContent,
  ClockContent,
  CountdownContent,
  FormContent,
  MenuSlotContent,
  SlideshowContent,
  SlotType,
  TickerContent,
} from '../types';
import { ClockWidget, CountdownWidget, SlideshowWidget, TickerWidget } from './DisplayWidgets';
import { MenuBoard } from './DisplayMenuBoard';
import DisplayButton from './DisplayButton';
import DisplayForm from './DisplayForm';

// Каноны админки — xl/lg/md/sm; в демо-данных seed встречаются l/m/s —
// принимаем оба варианта (клиенты откатываются на lg для неизвестных).
const TEXT_SIZE: Record<string, string> = {
  xl: '5rem',
  lg: '3.5rem',
  l: '3.5rem',
  md: '2.5rem',
  m: '2.5rem',
  sm: '1.5rem',
  s: '1.5rem',
};

export interface SlotRendererProps {
  slot: { type: SlotType; content: Record<string, unknown> };
  resolveMediaUrl: (mediaId: unknown) => string | undefined;
  slideshowMedia?: { id: string; url: string }[];
  // Интерактивный режим (рантайм-вьюер /display): button кликабельна и
  // выполняет действие, форма активна (ввод + отправка). По умолчанию false
  // — превью в редакторе: button только вид, форма отображается, но
  // отключена (FEATURE-interactive-screens.md §1, §3).
  interactive?: boolean;
  // Колбэк goto_preset (смена экрана) для кнопки в интерактивном режиме;
  // обработчик навигации живёт на стороне Display.tsx.
  onGotoPreset?: (presetId: string) => void;
  // Переход между страницами пресета для кнопки goto_page
  // (FEATURE-pages.md): 'next' — следующая (с последней — возврат к первой).
  onGotoPage?: (target: 'next' | number) => void;
  // Завершение видео ТЕКУЩЕЙ страницы → следующая страница. Рендерятся
  // только слоты активной страницы, поэтому срабатывает лишь на её видео.
  onVideoEnd?: () => void;
}

export default function SlotRenderer({
  slot,
  resolveMediaUrl,
  slideshowMedia = [],
  interactive = false,
  onGotoPreset,
  onGotoPage,
  onVideoEnd,
}: SlotRendererProps) {
  const content = slot.content;

  switch (slot.type) {
    case 'url': {
      const url = String(content.url ?? '');
      // v1.1.1: sandbox="" резал скрипты — большинство сайтов в iframe
      // рендерятся пустыми. Разрешаем скрипты/формы/попапы/тот же origin
      // (киоск доверяет содержимому слотов); X-Frame-Options целевого
      // сайта по-прежнему может запрещать встраивание — это его решение.
      return url ? (
        <iframe
          className="display-media"
          src={url}
          title="url"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-presenters"
          referrerPolicy="no-referrer"
        />
      ) : (
        <div className="display-slot-empty-label">URL не задан</div>
      );
    }
    case 'image': {
      const url = resolveMediaUrl(content.media_id);
      return url ? (
        <img className="display-media" src={url} alt="" />
      ) : (
        <div className="display-slot-empty-label">Нет изображения</div>
      );
    }
    case 'video': {
      const url = resolveMediaUrl(content.media_id);
      return url ? (
        <video
          className="display-media"
          src={url}
          autoPlay
          loop={content.loop !== false}
          muted={content.mute !== false}
          playsInline
          onEnded={onVideoEnd}
        />
      ) : (
        <div className="display-slot-empty-label">Нет видео</div>
      );
    }
    case 'text': {
      const size = TEXT_SIZE[String(content.size ?? 'md')] ?? TEXT_SIZE.md;
      const align = String(content.align ?? 'center');
      return (
        <div
          className="display-text"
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
          className="display-media"
          srcDoc={String(content.html ?? '')}
          title="html"
          sandbox="allow-scripts"
        />
      );
    case 'clock':
      return <ClockWidget content={content as unknown as ClockContent} />;
    case 'ticker':
      return <TickerWidget content={content as unknown as TickerContent} />;
    case 'countdown':
      return (
        <CountdownWidget content={content as unknown as CountdownContent} />
      );
    case 'slideshow':
      return (
        <SlideshowWidget
          content={content as unknown as SlideshowContent}
          media={slideshowMedia}
        />
      );
    case 'menu':
      return <MenuBoard content={content as unknown as MenuSlotContent} />;
    case 'button':
      return (
        <DisplayButton
          content={content as unknown as ButtonContent}
          interactive={interactive}
          onGotoPreset={onGotoPreset}
          onGotoPage={onGotoPage}
        />
      );
    case 'form':
      return (
        <DisplayForm
          content={content as unknown as FormContent}
          interactive={interactive}
        />
      );
    default:
      return null;
  }
}

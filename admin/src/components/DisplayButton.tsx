// Кнопка интерактивных экранов (kiosk/docs/FEATURE-interactive-screens.md §1).
// Рендер: text + style (bg/color/radius/font_size из content.style).
// ДЕЙСТВИЕ выполняется только в интерактивном режиме (веб-вьюер /display):
// open_url → window.open(url, '_blank'); goto_preset → колбэк onGotoPreset
// (смена экрана обработчиком на стороне Display). В режиме превью (редактор)
// кнопка НЕ кликабельна — только вид, чтобы не уводить из редактора.
import type { CSSProperties } from 'react';
import type { ButtonContent } from '../types';

export interface DisplayButtonProps {
  content: ButtonContent;
  // true = рантайм-вьюер (клик обрабатывается); false = превью редактора.
  interactive: boolean;
  // Вызывается при тапе goto_preset в интерактивном режиме.
  onGotoPreset?: (presetId: string) => void;
  // Вызывается при тапе goto_page в интерактивном режиме
  // (FEATURE-pages.md): 'next' — следующая страница (с последней —
  // возврат к первой), или номер страницы. Клик привязан именно к этой
  // кнопке, а не к любому клику по экрану.
  onGotoPage?: (target: 'next' | number) => void;
}

export default function DisplayButton({
  content,
  interactive,
  onGotoPreset,
  onGotoPage,
}: DisplayButtonProps) {
  const text = String(content.text ?? '');
  const style = content.style ?? {};

  // Индивидуальный стиль кнопки из content.style (необязательный блок).
  const buttonStyle: CSSProperties = {};
  if (typeof style.bg === 'string' && style.bg) {
    buttonStyle.backgroundColor = style.bg;
  }
  if (typeof style.color === 'string' && style.color) {
    buttonStyle.color = style.color;
  }
  if (typeof style.radius === 'number' && style.radius >= 0) {
    buttonStyle.borderRadius = `${style.radius}px`;
  }
  if (typeof style.font_size === 'number' && style.font_size > 0) {
    buttonStyle.fontSize = `${style.font_size}px`;
  }

  const handleClick = () => {
    // В превью редактора действие не выполняем (контракт §1).
    if (!interactive) return;
    if (content.action_type === 'open_url') {
      const url = String(content.url ?? '');
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (content.action_type === 'goto_preset') {
      const presetId = String(content.preset_id ?? '');
      if (presetId && onGotoPreset) onGotoPreset(presetId);
      return;
    }
    if (content.action_type === 'goto_page') {
      const page = content.page;
      if (onGotoPage && (page === 'next' || typeof page === 'number')) {
        onGotoPage(page);
      }
    }
  };

  return (
    <button
      type="button"
      className={
        interactive ? 'display-button' : 'display-button display-button-preview'
      }
      style={buttonStyle}
      onClick={handleClick}
    >
      {text || 'Кнопка'}
    </button>
  );
}
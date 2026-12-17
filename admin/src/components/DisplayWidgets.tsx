// Виджеты веб-вьюера (/display): часы, бегущая строка, обратный отсчёт,
// слайд-шоу. Контракт: kiosk/docs/FEATURE-widgets-menu.md (§1, §5).
// Интерактивное меню (MenuBoard) — в отдельном файле DisplayMenuBoard.tsx.

import { useEffect, useMemo, useState } from 'react';
import type {
  ClockContent,
  CountdownContent,
  SlideshowContent,
  TickerContent,
} from '../types';

const TICKER_SEPARATOR = '  •  ';

// ---------------------------------------------------------------------------
// Часы / дата
// ---------------------------------------------------------------------------

export function ClockWidget({ content }: { content: ClockContent }) {
  const [now, setNow] = useState(() => new Date());

  // Тик каждую секунду; очистка интервала при размонтировании.
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const is12h = content.format === '12h';
  const showSeconds = content.show_seconds === true;
  const showDate = content.show_date !== false;

  const hours24 = now.getHours();
  const hours = is12h ? hours24 % 12 || 12 : hours24;
  const minutes = now.getMinutes();
  const seconds = now.getSeconds();

  const pad = (n: number) => String(n).padStart(2, '0');
  const time = is12h
    ? `${pad(hours)}:${pad(minutes)}${showSeconds ? `:${pad(seconds)}` : ''} ${hours24 < 12 ? 'AM' : 'PM'}`
    : `${pad(hours)}:${pad(minutes)}${showSeconds ? `:${pad(seconds)}` : ''}`;

  const dateLabel = showDate
    ? now.toLocaleDateString('ru-RU', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

  return (
    <div className="widget-clock">
      <div className="widget-clock-time">{time}</div>
      {dateLabel && <div className="widget-clock-date">{dateLabel}</div>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Бегущая строка
// ---------------------------------------------------------------------------

export function TickerWidget({ content }: { content: TickerContent }) {
  const texts = Array.isArray(content.texts)
    ? content.texts.filter((t): t is string => typeof t === 'string' && t.trim() !== '')
    : [];
  const speed =
    typeof content.speed === 'number' && content.speed > 0
      ? content.speed
      : 20;

  if (texts.length === 0) {
    return (
      <div className="widget-ticker widget-slot-placeholder">
        Текст не задан
      </div>
    );
  }

  const line = texts.join(TICKER_SEPARATOR);

  return (
    <div className="widget-ticker">
      {/* Дублируем контент дважды — бесшовный цикл translateX(-100%). */}
      <div
        className="widget-ticker-track"
        style={{ animationDuration: `${speed}s` }}
      >
        <span className="widget-ticker-item">{line}</span>
        <span className="widget-ticker-item" aria-hidden="true">
          {line}
        </span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Обратный отсчёт
// ---------------------------------------------------------------------------

interface CountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
  invalid: boolean;
}

function diffParts(targetMs: number, nowMs: number): CountdownParts {
  const diff = targetMs - nowMs;
  if (Number.isNaN(targetMs)) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: false, invalid: true };
  }
  if (diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true, invalid: false };
  }
  const totalSeconds = Math.floor(diff / 1000);
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    expired: false,
    invalid: false,
  };
}

export function CountdownWidget({ content }: { content: CountdownContent }) {
  const targetRaw = typeof content.target === 'string' ? content.target : '';
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const parts = diffParts(targetRaw ? Date.parse(targetRaw) : NaN, nowMs);

  if (parts.invalid) {
    return (
      <div className="widget-countdown widget-slot-placeholder">
        Дата не задана
      </div>
    );
  }

  if (parts.expired) {
    const finished =
      typeof content.finished_text === 'string' && content.finished_text.trim()
        ? content.finished_text
        : 'Время вышло!';
    return (
      <div className="widget-countdown widget-countdown-finished">
        {content.label && (
          <div className="widget-countdown-label">{content.label}</div>
        )}
        <div className="widget-countdown-finished-text">{finished}</div>
      </div>
    );
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  const segments: Array<{ value: string; label: string }> = [
    { value: String(parts.days), label: 'Дн' },
    { value: pad(parts.hours), label: 'Чч' },
    { value: pad(parts.minutes), label: 'Мм' },
    { value: pad(parts.seconds), label: 'Сс' },
  ];

  return (
    <div className="widget-countdown">
      {content.label && (
        <div className="widget-countdown-label">{content.label}</div>
      )}
      <div className="widget-countdown-row">
        {segments.map((seg) => (
          <div className="widget-countdown-segment" key={seg.label}>
            <span className="widget-countdown-value">{seg.value}</span>
            <span className="widget-countdown-unit">{seg.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Слайд-шоу
// ---------------------------------------------------------------------------

interface SlideshowMedia {
  id: string;
  url: string;
}

export function SlideshowWidget({
  content,
  media,
}: {
  content: SlideshowContent;
  media: SlideshowMedia[];
}) {
  const mediaMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of media) map.set(m.id, m.url);
    return map;
  }, [media]);

  // Резолвим media_id → url; неизвестные id пропускаем.
  const slides = useMemo(() => {
    const ids = Array.isArray(content.media_ids) ? content.media_ids : [];
    const urls: string[] = [];
    for (const id of ids) {
      const url = typeof id === 'string' ? mediaMap.get(id) : undefined;
      if (url && !urls.includes(url)) urls.push(url);
    }
    return urls;
  }, [content.media_ids, mediaMap]);

  const intervalSec =
    typeof content.interval_sec === 'number' && content.interval_sec > 0
      ? content.interval_sec
      : 5;

  const [active, setActive] = useState(0);

  useEffect(() => {
    setActive(0);
  }, [slides.length]);

  useEffect(() => {
    if (slides.length < 2) return;
    const id = window.setInterval(
      () => setActive((prev) => (prev + 1) % slides.length),
      intervalSec * 1000,
    );
    return () => window.clearInterval(id);
  }, [slides, intervalSec]);

  if (slides.length === 0) {
    return (
      <div className="widget-slideshow widget-slot-placeholder">
        Нет изображений
      </div>
    );
  }

  return (
    <div className="widget-slideshow">
      {slides.map((url, i) => (
        <img
          key={url}
          className={
            i === active ? 'widget-slideshow-slide widget-slideshow-slide-active' : 'widget-slideshow-slide'
          }
          src={url}
          alt=""
        />
      ))}
    </div>
  );
}
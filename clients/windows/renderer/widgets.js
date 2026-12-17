'use strict';

// Kiosk Manager — Windows client display widgets (v1.1.0): часы, бегущая
// строка, обратный отсчёт, слайд-шоу. Паритет с админкой
// (admin/src/components/DisplayWidgets.tsx; контракт FEATURE-widgets-menu.md).
// slot-content.js делегирует сюда типы clock/ticker/countdown/slideshow;
// тип menu обработает window.KioskMenu (slot-menu.js). Загружается ДО app.js.
//
// Виджеты с таймерами (clock/countdown/slideshow) регистрируют интервалы
// в общем реестре; app.js вызывает KioskWidgets.reset() перед каждой полной
// перерисовкой, чтобы старые интервалы не протекали.

window.KioskWidgets = (function () {
  const timers = [];

  function everySecond(fn) {
    fn();
    timers.push(window.setInterval(fn, 1000));
  }

  function reset() {
    while (timers.length) window.clearInterval(timers.pop());
  }

  const SUPPORTED = {
    clock: true,
    ticker: true,
    countdown: true,
    slideshow: true,
    menu: true
  };

  function resolveMediaUrl(rawUrl, apiBase) {
    if (!rawUrl) return '';
    if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
    return (apiBase || '') + rawUrl;
  }

  const pad2 = (n) => String(n).padStart(2, '0');

  // ---------- Часы / дата (ClockWidget) ----------

  function makeClock(content) {
    const wrap = document.createElement('div');
    wrap.className = 'widget-clock';
    const timeEl = document.createElement('div');
    timeEl.className = 'widget-clock-time';
    const dateEl = document.createElement('div');
    dateEl.className = 'widget-clock-date';
    wrap.appendChild(timeEl);
    wrap.appendChild(dateEl);

    const is12h = content.format === '12h';
    const showSeconds = content.show_seconds === true;
    const showDate = content.show_date !== false;

    everySecond(function () {
      const now = new Date();
      const hours24 = now.getHours();
      const hours = is12h ? hours24 % 12 || 12 : hours24;
      let time = pad2(hours) + ':' + pad2(now.getMinutes());
      if (showSeconds) time += ':' + pad2(now.getSeconds());
      if (is12h) time += hours24 < 12 ? ' AM' : ' PM';
      timeEl.textContent = time;
      dateEl.textContent = showDate
        ? now.toLocaleDateString('ru-RU', {
            weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
          })
        : '';
    });
    return wrap;
  }

  // ---------- Бегущая строка (TickerWidget) ----------

  const TICKER_SEPARATOR = '  •  ';

  function makeTicker(content) {
    const texts = Array.isArray(content.texts)
      ? content.texts.filter((t) => typeof t === 'string' && t.trim() !== '')
      : [];
    const wrap = document.createElement('div');
    if (texts.length === 0) {
      wrap.className = 'widget-ticker widget-slot-placeholder';
      wrap.textContent = 'Текст не задан';
      return wrap;
    }
    wrap.className = 'widget-ticker';
    const speed =
      typeof content.speed === 'number' && content.speed > 0 ? content.speed : 20;
    const track = document.createElement('div');
    track.className = 'widget-ticker-track';
    track.style.animationDuration = speed + 's';
    const line = texts.join(TICKER_SEPARATOR);
    const item1 = document.createElement('span');
    item1.className = 'widget-ticker-item';
    item1.textContent = line;
    // Контент дублируется дважды — бесшовный цикл translateX(-50%).
    const item2 = item1.cloneNode(true);
    item2.setAttribute('aria-hidden', 'true');
    track.appendChild(item1);
    track.appendChild(item2);
    wrap.appendChild(track);
    return wrap;
  }

  // ---------- Обратный отсчёт (CountdownWidget) ----------

  function makeCountdown(content) {
    const targetRaw = typeof content.target === 'string' ? content.target : '';
    const targetMs = targetRaw ? Date.parse(targetRaw) : NaN;
    const wrap = document.createElement('div');
    wrap.className = 'widget-countdown';
    if (isNaN(targetMs)) {
      wrap.className = 'widget-countdown widget-slot-placeholder';
      wrap.textContent = 'Дата не задана';
      return wrap;
    }
    const labelEl = document.createElement('div');
    labelEl.className = 'widget-countdown-label';
    labelEl.textContent = content.label ? String(content.label) : '';
    const rowEl = document.createElement('div');
    rowEl.className = 'widget-countdown-row';
    const finishedEl = document.createElement('div');
    finishedEl.className = 'widget-countdown-finished-text';
    finishedEl.hidden = true;
    finishedEl.textContent = content.finished_text
      ? String(content.finished_text)
      : 'Время вышло!';
    wrap.appendChild(labelEl);
    wrap.appendChild(rowEl);
    wrap.appendChild(finishedEl);

    const units = ['Дн', 'Чч', 'Мм', 'Сс'];
    const valueEls = units.map((unitLabel) => {
      const box = document.createElement('div');
      box.className = 'widget-countdown-segment';
      const value = document.createElement('span');
      value.className = 'widget-countdown-value';
      const unit = document.createElement('span');
      unit.className = 'widget-countdown-unit';
      unit.textContent = unitLabel;
      box.appendChild(value);
      box.appendChild(unit);
      rowEl.appendChild(box);
      return value;
    });

    everySecond(function () {
      const diff = targetMs - Date.now();
      if (diff <= 0) {
        rowEl.hidden = true;
        finishedEl.hidden = false;
        return;
      }
      rowEl.hidden = false;
      finishedEl.hidden = true;
      const total = Math.floor(diff / 1000);
      valueEls[0].textContent = String(Math.floor(total / 86400));
      valueEls[1].textContent = pad2(Math.floor((total % 86400) / 3600));
      valueEls[2].textContent = pad2(Math.floor((total % 3600) / 60));
      valueEls[3].textContent = pad2(total % 60);
    });
    return wrap;
  }

  // ---------- Слайд-шоу (SlideshowWidget) ----------

  function makeSlideshow(content, mediaMap, apiBase) {
    const wrap = document.createElement('div');
    const ids = Array.isArray(content.media_ids) ? content.media_ids : [];
    const urls = [];
    for (const id of ids) {
      const entry = mediaMap && mediaMap[String(id)];
      const url = entry && entry.url ? resolveMediaUrl(entry.url, apiBase) : '';
      if (url && urls.indexOf(url) === -1) urls.push(url);
    }
    if (urls.length === 0) {
      wrap.className = 'widget-slideshow widget-slot-placeholder';
      wrap.textContent = 'Нет изображений';
      return wrap;
    }
    wrap.className = 'widget-slideshow';
    const slides = urls.map((url, index) => {
      const img = document.createElement('img');
      img.className =
        'widget-slideshow-slide' +
        (index === 0 ? ' widget-slideshow-slide-active' : '');
      img.src = url;
      img.alt = '';
      wrap.appendChild(img);
      return img;
    });
    if (slides.length >= 2) {
      const intervalSec =
        typeof content.interval_sec === 'number' && content.interval_sec > 0
          ? content.interval_sec
          : 5;
      let active = 0;
      timers.push(
        window.setInterval(function () {
          slides[active].classList.remove('widget-slideshow-slide-active');
          active = (active + 1) % slides.length;
          slides[active].classList.add('widget-slideshow-slide-active');
        }, intervalSec * 1000)
      );
    }
    return wrap;
  }

  // ---------- Диспетчер ----------

  function make(type, content, mediaMap, apiBase, ctx) {
    switch (type) {
      case 'clock':
        return makeClock(content);
      case 'ticker':
        return makeTicker(content);
      case 'countdown':
        return makeCountdown(content);
      case 'slideshow':
        return makeSlideshow(content, mediaMap, apiBase);
      case 'menu':
        return window.KioskMenu ? window.KioskMenu.make(content, ctx) : null;
      default:
        return null;
    }
  }

  return { SUPPORTED: SUPPORTED, make: make, reset: reset };
})();

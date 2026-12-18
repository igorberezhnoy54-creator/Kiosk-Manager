'use strict';

// Kiosk Manager — Windows client slot rendering helpers (v1.2.0).
// [Agent: Client-Windows] [Free-form layout]
//
// Файлы разделены, чтобы каждый ассет рендерера оставался в лимите
// 400 строк: интерактивные элементы (button/form) — slot-interactive.js
// (window.KioskInteractive, паритет с interactive.js Android-клиента;
// goto_page — FEATURE-pages.md §3), виджеты отображения — widgets.js +
// slot-menu.js, страницы пресета — pages.js. index.html загружает эти
// файлы ДО app.js; здесь экспортируется window.KioskSlots.
// Positioning logic mirrors clients/android/app/src/main/assets/renderer.js
// so both clients render free-form and grid slots identically
// (kiosk/docs/FEATURE-freeform-editor.md §3).

window.KioskSlots = (function () {
  // ---------- Free-form detection (contract §3) ----------

  // A slot is free-form when x, y, width and height are all present
  // (non-null). Otherwise it is a legacy grid slot (row/col + grid).
  function isFreeFormSlot(slot) {
    if (!slot) return false;
    const fields = [slot.x, slot.y, slot.width, slot.height];
    for (let i = 0; i < fields.length; i++) {
      const value = fields[i];
      if (value === null || value === undefined || !isFinite(Number(value))) {
        return false;
      }
    }
    return true;
  }

  // ---------- Media resolution ----------

  function resolveMediaUrl(rawUrl, apiBase) {
    if (!rawUrl) return '';
    if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
    return (apiBase || '') + rawUrl;
  }

  function findMediaUrl(mediaId, mediaMap) {
    if (!mediaId || !mediaMap) return '';
    const entry = mediaMap[String(mediaId)];
    return entry && entry.url ? entry.url : '';
  }

  function buildMediaMap(mediaList) {
    const map = {};
    if (Array.isArray(mediaList)) {
      for (const item of mediaList) {
        if (item && item.id) {
          map[String(item.id)] = item;
        }
      }
    }
    return map;
  }

  // open_url: only http/https leave the app, and only through the main
  // process (shell.openExternal); main.js re-validates the scheme.
  function openExternalUrl(url) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    if (window.api && typeof window.api.openUrl === 'function') {
      window.api.openUrl(url);
    }
  }

  // ---------- Slot element ----------

  function makeSlotElement(slot, mediaMap, apiBase, ctx) {
    const handlers = ctx || {};
    const wrapper = document.createElement('div');
    const type = slot && slot.type ? String(slot.type) : '';
    const content = (slot && slot.content) || {};

    wrapper.className = 'slot slot--' + (type || 'empty');

    if (isFreeFormSlot(slot)) {
      // Free-form: absolute positioning in % of the canvas
      // (left/top/width/height + z-index), contract §3.
      wrapper.classList.add('slot--free');
      wrapper.style.left = Number(slot.x) + '%';
      wrapper.style.top = Number(slot.y) + '%';
      wrapper.style.width = Number(slot.width) + '%';
      wrapper.style.height = Number(slot.height) + '%';
      wrapper.style.zIndex = String(Math.trunc(Number(slot.z_index) || 0));
    } else {
      // Legacy grid fallback: place by row/col inside the CSS grid.
      wrapper.style.gridRow = String((slot.row || 0) + 1);
      wrapper.style.gridColumn = String((slot.col || 0) + 1);
    }

    if (type === 'url') {
      const iframe = document.createElement('iframe');
      iframe.src = String(content.url || '');
      iframe.setAttribute('loading', 'lazy');
      iframe.setAttribute('referrerpolicy', 'no-referrer');
      wrapper.appendChild(iframe);
    } else if (type === 'image') {
      const img = document.createElement('img');
      const url = resolveMediaUrl(content.url || findMediaUrl(content.media_id, mediaMap), apiBase);
      img.src = url;
      img.alt = 'Изображение киоска';
      wrapper.appendChild(img);
    } else if (type === 'video') {
      const video = document.createElement('video');
      const url = resolveMediaUrl(content.url || findMediaUrl(content.media_id, mediaMap), apiBase);
      video.src = url;
      video.autoplay = true;
      video.loop = content.loop !== false;
      video.muted = content.mute !== false;
      video.preload = 'auto';
      video.playsInline = true;
      // videoEnd → следующая страница (FEATURE-pages.md): рендерится
      // только активная страница, поэтому событие приходит лишь от видео
      // текущей страницы.
      video.addEventListener('ended', function () {
        if (handlers.onVideoEnd) handlers.onVideoEnd();
      });
      wrapper.appendChild(video);
    } else if (type === 'text') {
      const box = document.createElement('div');
      box.className = 'slot-text';
      const size = ['xl', 'lg', 'md', 'sm'].includes(content.size) ? content.size : 'lg';
      box.classList.add('slot-text--' + size);
      box.textContent = String(content.text || '');
      const align = ['left', 'center', 'right'].includes(content.align) ? content.align : 'center';
      wrapper.classList.add('align-' + align);
      wrapper.appendChild(box);
    } else if (type === 'html') {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('sandbox', 'allow-scripts');
      iframe.srcdoc = String(content.html || '');
      wrapper.appendChild(iframe);
    } else if (type === 'button' && window.KioskInteractive) {
      // Интерактивные экраны (FEATURE-interactive-screens.md §1; goto_page —
      // FEATURE-pages.md §3): кнопка живёт в slot-interactive.js.
      wrapper.appendChild(window.KioskInteractive.makeButtonElement(content, handlers));
    } else if (type === 'form' && window.KioskInteractive) {
      // Интерактивные экраны (§3): поля + tap-input + отправка.
      wrapper.appendChild(window.KioskInteractive.makeFormElement(content, handlers.onSubmitForm));
    } else if (window.KioskWidgets && window.KioskWidgets.SUPPORTED[type]) {
      // Виджеты v1.1.0 (часы/тикер/отсчёт/слайд-шоу/меню) — widgets.js + slot-menu.js.
      wrapper.appendChild(window.KioskWidgets.make(type, content, mediaMap, apiBase, handlers));
    } else {
      const err = document.createElement('div');
      err.className = 'slot-error';
      err.textContent = 'Неизвестный тип слота: ' + (type || '—');
      wrapper.appendChild(err);
    }

    return wrapper;
  }

  return {
    isFreeFormSlot: isFreeFormSlot,
    makeSlotElement: makeSlotElement,
    buildMediaMap: buildMediaMap,
    openExternalUrl: openExternalUrl
  };
})();

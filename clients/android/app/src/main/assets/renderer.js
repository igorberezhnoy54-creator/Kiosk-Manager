'use strict';

// Kiosk Manager — Android client renderer logic (Phase 6; interactive
// screens Phase 7). [Agent: Client-Android]
//
// Functional parity with clients/windows/renderer/app.js + slot-content.js:
// same layout logic (free-form absolute positioning + legacy grid fallback
// per FEATURE-freeform-editor.md §3), same slot types (url/image/video/
// text/html, plus button/form rendered through window.KioskInteractive),
// same offline badge. Deliberate differences (unchanged from Phase 6):
//   * no localStorage and no polling here: PresetRenderer (Kotlin) pushes
//     payloads via evaluateJavascript("applyPreset(<json>)"); polling
//     (60 s) and heartbeat (30 s) live in MainActivity;
//   * media URLs are resolved to absolute by Kotlin (Config.API_BASE)
//     before applyPreset, so resolveMediaUrl() below is a passthrough kept
//     for safety; findMediaUrl() stays as a defensive fallback for
//     media_id-only slots;
//   * the offline badge is toggled from Kotlin via setOffline(bool); the
//     back button (goto_preset stack) via interactive.js setBackVisible(bool);
//   * activation is a separate page (activation.html), bridged via
//     window.Android.activate().
//
// Split out of renderer.html so each asset stays under the 400-line project
// limit; styling lives in assets/renderer.css, button/form widgets and the
// form submission in assets/interactive.js (loaded before this file).

(function () {
  const appEl = document.getElementById('app');
  const offlineBadge = document.getElementById('offline-badge');

  // ---------- Offline badge ----------

  function setOffline(isOffline) {
    if (!offlineBadge) return;
    if (isOffline) {
      offlineBadge.classList.add('visible');
      offlineBadge.setAttribute('aria-hidden', 'false');
    } else {
      offlineBadge.classList.remove('visible');
      offlineBadge.setAttribute('aria-hidden', 'true');
    }
  }

  // ---------- Rendering ----------

  function resolveMediaUrl(rawUrl) {
    // Kotlin already prefixed API_BASE for relative URLs; anything
    // arriving here is absolute (http/https) or empty.
    if (!rawUrl) return '';
    return rawUrl;
  }

  function findMediaUrl(mediaId, mediaMap) {
    if (!mediaId || !mediaMap) return '';
    const entry = mediaMap[String(mediaId)];
    return entry && entry.url ? entry.url : '';
  }

  function buildMediaMap(mediaList) {
    const map = {};
    if (Array.isArray(mediaList)) {
      for (let i = 0; i < mediaList.length; i++) {
        const item = mediaList[i];
        if (item && item.id) {
          map[String(item.id)] = item;
        }
      }
    }
    return map;
  }

  // A slot is free-form when x, y, width and height are all present
  // (non-null) -> absolute positioning in % of the canvas; otherwise
  // it is a legacy grid slot (row/col + grid). Contract §3.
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

  function makeSlotElement(slot, mediaMap, apiBase, ctx) {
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
      const url = resolveMediaUrl(content.url || findMediaUrl(content.media_id, mediaMap));
      img.src = url;
      img.alt = 'Изображение киоска';
      wrapper.appendChild(img);
    } else if (type === 'video') {
      const video = document.createElement('video');
      const url = resolveMediaUrl(content.url || findMediaUrl(content.media_id, mediaMap));
      video.src = url;
      video.autoplay = true;
      video.loop = content.loop !== false;
      video.muted = content.mute !== false;
      video.preload = 'auto';
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      // videoEnd → следующая страница (FEATURE-pages.md): рендерится
      // только активная страница, поэтому событие приходит лишь от видео
      // текущей страницы.
      video.addEventListener('ended', function () {
        if (ctx && ctx.onVideoEnd) ctx.onVideoEnd();
      });
      wrapper.appendChild(video);
    } else if (type === 'text') {
      const box = document.createElement('div');
      box.className = 'slot-text';
      const sizes = ['xl', 'lg', 'md', 'sm'];
      const size = sizes.indexOf(content.size) !== -1 ? content.size : 'lg';
      box.classList.add('slot-text--' + size);
      box.textContent = String(content.text || '');
      const aligns = ['left', 'center', 'right'];
      const align = aligns.indexOf(content.align) !== -1 ? content.align : 'center';
      wrapper.classList.add('align-' + align);
      wrapper.appendChild(box);
    } else if (type === 'html') {
      const htmlFrame = document.createElement('iframe');
      htmlFrame.setAttribute('sandbox', 'allow-scripts');
      htmlFrame.srcdoc = String(content.html || '');
      wrapper.appendChild(htmlFrame);
    } else if (type === 'button' && window.KioskInteractive) {
      // Interactive screens (FEATURE-interactive-screens.md §1; goto_page —
      // FEATURE-pages.md §3): widget lives in interactive.js.
      wrapper.appendChild(window.KioskInteractive.makeButtonElement(content, ctx));
    } else if (type === 'form' && window.KioskInteractive) {
      // Interactive screens (§3): fields + tap-input + submit.
      wrapper.appendChild(window.KioskInteractive.makeFormElement(content));
    } else if (window.KioskWidgets && window.KioskWidgets.SUPPORTED[type]) {
      // Виджеты v1.1.0 (часы/тикер/отсчёт/слайд-шоу/меню) — widgets.js + kiosk-menu.js.
      wrapper.appendChild(window.KioskWidgets.make(type, content, mediaMap, apiBase || '', ctx));
    } else {
      // Unknown type (also covers button/form if interactive.js failed
      // to load — graceful degradation, the rest of the screen works).
      const err = document.createElement('div');
      err.className = 'slot-error';
      err.textContent = 'Неизвестный тип слота: ' + (type || '—');
      wrapper.appendChild(err);
    }

    return wrapper;
  }

  // Рендеринг через контроллер страниц (pages.js, FEATURE-pages.md):
  // активная страница, таймер автопереключения (duration_sec), переходы
  // с циклом с последней на первую, videoEnd/gotoPage для слотов. На
  // Android media URL абсолютизированы Kotlin (Config.apiRoot) — apiBase
  // пустой.
  let pageController = null;
  let lastPayload = null;

  function renderPreset(payload) {
    if (!payload || !appEl) return;
    lastPayload = payload;
    if (!pageController) {
      pageController = window.KioskPages.create({
        appEl: appEl,
        getPayload: () => lastPayload,
        getApiBase: () => '',
        buildMediaMap: buildMediaMap,
        makeSlot: makeSlotElement,
        callbacks: {
          // Android: goto_preset/open_url/формы — через Kotlin-мост
          // (interactive.js, MainActivity); контроллеру страниц нужны
          // только переходы между страницами и videoEnd.
          onNavigate: () => {},
          onOpenUrl: () => {},
          onSubmitForm: () => Promise.resolve({ ok: false }),
          getToken: () => '',
        },
        onBeforeRender: () => {
          // Таймеры виджетов (часы/отсчёт/слайд-шоу) гасим перед пересборкой.
          if (window.KioskWidgets && window.KioskWidgets.reset) window.KioskWidgets.reset();
        },
      });
    }
    const preset = payload.preset || payload;
    const presetId = preset && preset.id ? preset.id : null;
    pageController.load(payload.pages, payload.slots || [], presetId);
  }

  // ---------- Bridge to Kotlin ----------
  // PresetRenderer / MainActivity invoke these globals through
  // webView.evaluateJavascript with a generated script string.

  window.applyPreset = renderPreset;
  window.setOffline = setOffline;
})();
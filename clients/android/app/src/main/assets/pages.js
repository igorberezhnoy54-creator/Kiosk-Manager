'use strict';

// Kiosk Manager — контроллер страниц рендерера клиента (v1.2.0,
// FEATURE-pages.md). Хранит страницы пресета, активную страницу и таймер
// автопереключения (duration_sec текущей страницы; 0 — выключен).
// Переходы с циклом: с последней страницы — возврат к первой. Таймер
// стартует при входе на страницу и сбрасывается при уходе/смене страницы
// (в т.ч. при ручном переходе кнопкой goto_page).
//
// Рендерится ТОЛЬКО активная страница — поэтому videoEnd срабатывает лишь
// на видео текущей страницы, а клик кнопки (goto_page) привязан к
// конкретному элементу, а не к любому клику по экрану.
//
// Загружается ДО app.js; экспортирует window.KioskPages. Используется
// обоими нативными клиентами (Windows и Android — паритет).

window.KioskPages = (function () {
  /**
   * Создаёт контроллер страниц.
   * opts:
   *   appEl        — контейнер отрисовки;
   *   getPayload() — текущий payload пресета ({preset, pages, media});
   *   getApiBase() — базовый URL API;
   *   buildMediaMap(mediaList) — карта media по id;
   *   makeSlot(slot, mediaMap, apiBase, ctx) — построение элемента слота;
   *   callbacks    — {onNavigate, onOpenUrl, onSubmitForm, getToken};
   *   onBeforeRender() — хук перед перерисовкой (сброс таймеров виджетов).
   */
  function create(opts) {
    const appEl = opts.appEl;
    let pages = [];
    let pageIndex = 0;
    let timerId = null;
    let lastPresetId = null;

    function clearTimer() {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    }

    // DOM активной страницы: сетка/ориентация — из пресета, слоты — из
    // страницы, медиа — из payload (общее для всех страниц).
    function buildPage(page) {
      const payload = opts.getPayload();
      if (!payload || !appEl) return;
      const preset = payload.preset || payload;
      const slots = Array.isArray(page && page.slots) ? page.slots : [];
      const mediaList = Array.isArray(payload.media)
        ? payload.media
        : (payload.preset && Array.isArray(payload.preset.media)
            ? payload.preset.media
            : []);
      const grid = (preset && preset.grid) || { cols: 1, rows: 1 };
      const cols = Math.max(1, Number(grid.cols) || 1);
      const rows = Math.max(1, Number(grid.rows) || 1);
      const orientation =
        preset && preset.orientation === 'portrait'
          ? 'portrait'
          : 'landscape';

      appEl.innerHTML = '';
      const gridEl = document.createElement('div');
      gridEl.className = 'kiosk-grid kiosk-grid--' + orientation;
      gridEl.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
      gridEl.style.gridTemplateRows = 'repeat(' + rows + ', 1fr)';

      const mediaMap = opts.buildMediaMap(mediaList);
      const apiBase = opts.getApiBase();
      const ctx = {
        onNavigate: opts.callbacks.onNavigate,
        onOpenUrl: opts.callbacks.onOpenUrl,
        onSubmitForm: opts.callbacks.onSubmitForm,
        getToken: opts.callbacks.getToken,
        apiBase: apiBase,
        onGotoPage: gotoPage,
        onVideoEnd: next,
      };
      for (const slot of slots) {
        gridEl.appendChild(opts.makeSlot(slot, mediaMap, apiBase, ctx));
      }
      appEl.appendChild(gridEl);
    }

    function renderCurrent() {
      const page = pages[pageIndex];
      if (!page) return;
      // Таймер гасится при каждом входе на страницу: отсчёт новой
      // страницы начинается с момента входа.
      clearTimer();
      if (opts.onBeforeRender) opts.onBeforeRender();
      buildPage(page);
      const duration = Number(page.duration_sec) || 0;
      if (duration > 0 && pages.length > 1) {
        timerId = setTimeout(function () {
          gotoPage('next');
        }, duration * 1000);
      }
    }

    function gotoPage(target) {
      if (!pages.length) return;
      clearTimer();
      if (target === 'next') {
        pageIndex = (pageIndex + 1) % pages.length;
      } else {
        const n = Number(target);
        pageIndex = Number.isFinite(n)
          ? ((n % pages.length) + pages.length) % pages.length
          : 0;
      }
      renderCurrent();
    }

    function next() {
      gotoPage('next');
    }

    // Загрузка страниц нового payload. При смене пресета (другой preset.id)
    // — возврат на первую страницу; при том же пресете — индекс сохраняется
    // (ограничивается сверху, если страниц стало меньше).
    function load(payloadPages, fallbackSlots, presetId) {
      pages =
        Array.isArray(payloadPages) && payloadPages.length
          ? payloadPages
          : [{ name: '', duration_sec: 0, slots: fallbackSlots || [] }];
      const samePreset = presetId != null && presetId === lastPresetId;
      if (!samePreset || pageIndex >= pages.length) pageIndex = 0;
      lastPresetId = presetId != null ? presetId : null;
      renderCurrent();
    }

    function reset() {
      clearTimer();
      pages = [];
      pageIndex = 0;
      lastPresetId = null;
    }

    return { load, gotoPage, next, reset };
  }

  return { create };
})();

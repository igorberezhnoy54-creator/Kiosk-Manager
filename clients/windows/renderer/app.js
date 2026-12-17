'use strict';

// Kiosk Manager — Windows client renderer logic (Phase 5, vanilla JS).
// [Agent: Client-Windows] [Phase 5]
// Flow: getConfig -> activation (if no token) -> preset polling (60 s)
//       + heartbeat (30 s) + offline cache rendering.

(function () {
  const APP_VERSION = '1.1.0';
  const PLATFORM = 'windows';
  // v1.1.0: опрос 60с → 20с — пресеты отрабатывают быстрее.
  const PRESET_POLL_INTERVAL_MS = 20000;
  const HEARTBEAT_INTERVAL_MS = 30000;

  const LS_TOKEN = 'kiosk_token';
  const LS_PRESET_CACHE = 'kiosk_preset_cache';
  const LS_KIOSK_ID = 'kiosk_id';
  const LS_SERIAL = 'kiosk_serial';

  // ---------- DOM refs ----------

  const appEl = document.getElementById('app');
  const activationEl = document.getElementById('activation');
  const activationForm = document.getElementById('activation-form');
  const activationSubmit = document.getElementById('activation-submit');
  const activationError = document.getElementById('activation-error');
  const offlineBadge = document.getElementById('offline-badge');
  const backButtonEl = document.getElementById('back-button');

  // ---------- State ----------

  let apiBase = '';
  let presetPollTimer = null;
  let heartbeatTimer = null;
  let loopsStarted = false;
  let heartbeatErrors = 0;

  // goto_preset navigation (FEATURE-interactive-screens.md §1): a stack of
  // previously shown payloads; the back button is visible only while the
  // stack is non-empty. The offline cache always stores the kiosk-assigned
  // preset, never a navigated screen.
  let screenStack = [];
  let currentPayload = null;
  // Сигнатура: перерисовка только при реальном изменении контента
  // (плееры не перезапускаются на одинаковых опросах).
  let lastSignature = null;
  function payloadSignature(payload) {
    try { return JSON.stringify(payload); } catch (_err) { return ''; }
  }

  // ---------- Storage helpers ----------

  function lsGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_err) {
      return null;
    }
  }

  function lsSet(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch (_err) {
      // Ignore storage failures (private mode, quota, etc.).
    }
  }

  function readPresetCache() {
    const raw = lsGet(LS_PRESET_CACHE);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (_err) {
      return null;
    }
  }

  function savePresetCache(payload) {
    lsSet(LS_PRESET_CACHE, JSON.stringify(payload));
  }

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

  // ---------- Activation ----------

  function showActivation(message) {
    if (!activationEl) return;
    activationEl.hidden = false;
    if (message && activationError) {
      activationError.textContent = message;
    }
    stopLoops();
  }

  function hideActivation() {
    if (!activationEl) return;
    activationEl.hidden = true;
    if (activationError) activationError.textContent = '';
  }

  async function handleActivate(event) {
    event.preventDefault();
    const kioskIdInput = document.getElementById('activation-kiosk-id');
    const serialInput = document.getElementById('activation-serial');
    const kioskId = kioskIdInput ? kioskIdInput.value.trim() : '';
    const serial = serialInput ? serialInput.value.trim() : '';

    if (!serial) {
      if (activationError) {
        activationError.textContent = 'Введите серийный номер киоска.';
      }
      return;
    }

    if (activationSubmit) activationSubmit.disabled = true;
    if (activationError) activationError.textContent = '';

    try {
      const result = await window.api.call(
        '/api/client/activate',
        'POST',
        {
          kiosk_id: kioskId || null,
          serial: serial,
          app_version: APP_VERSION,
          platform: PLATFORM
        },
        null
      );

      if (!result || !result.ok) {
        let detail = 'Сервер отклонил активацию.';
        if (result && result.data && typeof result.data.detail === 'string') {
          detail = result.data.detail;
        } else if (result && result.status === 409) {
          detail = 'Серийный номер не совпадает с записью киоска.';
        } else if (result && result.error) {
          detail = 'Сеть недоступна: ' + result.error;
        }
        throw new Error(detail);
      }

      const data = result.data || {};
      const token = data.api_token;
      if (!token) {
        throw new Error('Сервер не вернул api_token.');
      }

      lsSet(LS_TOKEN, token);
      lsSet(LS_KIOSK_ID, kioskId);
      lsSet(LS_SERIAL, serial);

      // Fire-and-forget activation event (parity with the Android client).
      window.api.call(
        '/api/client/events',
        'POST',
        { event_type: 'client_activated', payload: { kiosk_id: kioskId } },
        token
      );

      if (data.preset) {
        savePresetCache(data);
      }

      hideActivation();
      startLoops();

      // Immediately render whatever we have (activation payload or cache).
      const cached = readPresetCache();
      if (cached) {
        renderPreset(cached);
      }
    } catch (err) {
      if (activationError) {
        activationError.textContent = err && err.message ? err.message : 'Ошибка активации.';
      }
    } finally {
      if (activationSubmit) activationSubmit.disabled = false;
    }
  }

  // ---------- Rendering ----------

  function renderPreset(payload) {
    if (!payload || !appEl) return;
    currentPayload = payload;
    lastSignature = payloadSignature(payload);
    // Таймеры виджетов (часы/отсчёт/слайд-шоу) гасим перед пересборкой DOM.
    if (window.KioskWidgets && window.KioskWidgets.reset) window.KioskWidgets.reset();

    // Support both shapes: top-level {preset, slots, media}
    // and nested payload.preset.media per contract notes.
    const preset = payload.preset || payload;
    const slots = Array.isArray(payload.slots) ? payload.slots : [];
    const mediaList = Array.isArray(payload.media)
      ? payload.media
      : (payload.preset && Array.isArray(payload.preset.media) ? payload.preset.media : []);
    const grid = (preset && preset.grid) || { cols: 1, rows: 1 };
    const cols = Math.max(1, Number(grid.cols) || 1);
    const rows = Math.max(1, Number(grid.rows) || 1);
    const orientation = preset && preset.orientation === 'portrait' ? 'portrait' : 'landscape';

    appEl.innerHTML = '';

    const gridEl = document.createElement('div');
    gridEl.className = 'kiosk-grid kiosk-grid--' + orientation;
    gridEl.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
    gridEl.style.gridTemplateRows = 'repeat(' + rows + ', 1fr)';

    // Slot construction (free-form absolute positioning + legacy grid
    // fallback) lives in slot-content.js -> window.KioskSlots.
    const mediaMap = window.KioskSlots.buildMediaMap(mediaList);
    const ctx = {
      onNavigate: navigateToPreset,
      onOpenUrl: window.KioskSlots.openExternalUrl,
      onSubmitForm: window.KioskSlots.submitFormData,
      getToken: () => lsGet(LS_TOKEN),
      apiBase: apiBase
    };
    for (const slot of slots) {
      gridEl.appendChild(window.KioskSlots.makeSlotElement(slot, mediaMap, apiBase, ctx));
    }

    appEl.appendChild(gridEl);
  }

  // ---------- Interactive navigation (goto_preset + back) ----------

  // Load an arbitrary preset by id (GET /api/client/preset/{preset_id},
  // kiosk token) and switch the screen to it, pushing the current screen
  // onto the stack. Failures (network/404) leave the current screen alone.
  async function navigateToPreset(presetId) {
    const token = lsGet(LS_TOKEN);
    if (!token || !presetId) return;

    let result;
    try {
      result = await window.api.call(
        '/api/client/preset/' + encodeURIComponent(presetId),
        'GET',
        null,
        token
      );
    } catch (_err) {
      result = null;
    }

    if (result && result.ok && result.data) {
      if (currentPayload) {
        screenStack.push(currentPayload);
      }
      renderPreset(result.data);
    }
    updateBackButton();
  }

  // Back button: return to the previous screen.
  function goBack() {
    if (screenStack.length === 0) return;
    const previous = screenStack.pop();
    renderPreset(previous);
    updateBackButton();
  }

  function updateBackButton() {
    if (backButtonEl) backButtonEl.hidden = screenStack.length === 0;
  }

  // ---------- Polling & heartbeat ----------

  async function pollPreset() {
    const token = lsGet(LS_TOKEN);
    if (!token) return;

    let result;
    try {
      result = await window.api.call('/api/client/preset', 'GET', null, token);
    } catch (_err) {
      result = { ok: false, status: 0, error: 'network-error' };
    }

    if (result && result.ok && result.data) {
      savePresetCache(result.data);
      // Покуда активен goto_preset-переход — только кэш; при неизменном
      // payload не перерисовываем (плееры не перезапускаются).
      if (screenStack.length === 0 && payloadSignature(result.data) !== lastSignature) {
        renderPreset(result.data);
      }
      setOffline(false);
    } else {
      // Сеть/сервер недоступны: бейдж + кэш (если он отличается от экранного).
      setOffline(true);
      if (screenStack.length === 0) {
        const cached = readPresetCache();
        if (cached && payloadSignature(cached) !== lastSignature) {
          renderPreset(cached);
        }
      }
    }
  }

  async function sendHeartbeat() {
    const token = lsGet(LS_TOKEN);
    if (!token) return;

    try {
      const result = await window.api.call(
        '/api/client/heartbeat',
        'POST',
        {
          app_version: APP_VERSION,
          uptime_sec: Math.floor(processUptimeSeconds())
        },
        token
      );
      if (!result || !result.ok) {
        heartbeatErrors += 1;
      }
    } catch (_err) {
      // Silent by design: only the error counter tracks failures.
      heartbeatErrors += 1;
    }
  }

  function processUptimeSeconds() {
    // performance.now() is milliseconds since page load.
    return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
  }

  function startLoops() {
    if (loopsStarted) return;
    loopsStarted = true;

    pollPreset();
    sendHeartbeat();

    presetPollTimer = window.setInterval(pollPreset, PRESET_POLL_INTERVAL_MS);
    heartbeatTimer = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);
  }

  function stopLoops() {
    if (presetPollTimer !== null) {
      window.clearInterval(presetPollTimer);
      presetPollTimer = null;
    }
    if (heartbeatTimer !== null) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    loopsStarted = false;
  }

  // ---------- Boot ----------

  async function boot() {
    try {
      const config = await window.api.getConfig();
      apiBase = config && config.api_base ? config.api_base : '';
    } catch (_err) {
      apiBase = '';
    }

    const token = lsGet(LS_TOKEN);
    if (!token) {
      showActivation('');
      return;
    }

    hideActivation();
    // Show the cached preset immediately so an offline start never shows
    // a blank screen (parity with the Android client's renderCached()).
    const cached = readPresetCache();
    if (cached) {
      renderPreset(cached);
    }
    startLoops();
  }

  if (activationForm) {
    activationForm.addEventListener('submit', handleActivate);
  }

  if (backButtonEl) {
    backButtonEl.addEventListener('click', goBack);
  }

  boot();
})();

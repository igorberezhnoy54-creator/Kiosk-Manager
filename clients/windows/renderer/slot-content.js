'use strict';

// Kiosk Manager — Windows client slot rendering helpers.
// [Agent: Client-Windows] [Free-form layout]
//
// Split out of app.js so each renderer asset stays under 400 lines.
// index.html loads this file BEFORE app.js; it exposes window.KioskSlots.
// Positioning logic mirrors clients/android/app/src/main/assets/renderer.html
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

  // ---------- Buttons (FEATURE-interactive-screens.md §1) ----------

  // Slot type=button: text + style (bg/color/radius/font_size). Tap fires
  // the action: goto_preset -> ctx.onNavigate(preset_id); open_url ->
  // ctx.onOpenUrl(url) (external browser, never inside the WebView).
  function makeButtonElement(content, ctx) {
    const handlers = ctx || {};
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'kiosk-button';
    btn.textContent = String(content.text || '');
    const style = content.style || {};
    if (style.bg) btn.style.background = String(style.bg);
    if (style.color) btn.style.color = String(style.color);
    if (style.radius != null) btn.style.borderRadius = Number(style.radius) + 'px';
    if (style.font_size != null) btn.style.fontSize = Number(style.font_size) + 'px';
    btn.addEventListener('click', function () {
      const action = content.action_type;
      if (action === 'goto_preset') {
        const presetId = content.preset_id;
        if (presetId && typeof handlers.onNavigate === 'function') {
          handlers.onNavigate(String(presetId));
        }
      } else if (action === 'open_url') {
        const url = content.url;
        if (url && typeof handlers.onOpenUrl === 'function') {
          handlers.onOpenUrl(String(url));
        }
      }
    });
    return btn;
  }

  // ---------- Forms (FEATURE-interactive-screens.md §3) ----------

  // One form field: text -> input, textarea -> textarea, rating -> star
  // buttons 1..max (tap-select), choice -> option buttons (tap-select).
  // Returns { id, required, el, getValue, setInvalid }.
  function makeFieldControl(field, values) {
    const id = String(field.id || '');
    const required = !!field.required;
    const box = document.createElement('div');
    box.className = 'kiosk-form-field';

    const label = document.createElement('div');
    label.className = 'kiosk-form-label';
    label.textContent = String(field.label || '');
    if (required) {
      const star = document.createElement('span');
      star.className = 'kiosk-form-required';
      star.textContent = ' *';
      label.appendChild(star);
    }
    box.appendChild(label);

    const type = String(field.type || '');
    let getValue;

    if (type === 'text' || type === 'textarea') {
      const input = document.createElement(type === 'text' ? 'input' : 'textarea');
      if (type === 'text') input.setAttribute('type', 'text');
      input.className = type === 'text' ? 'kiosk-input' : 'kiosk-textarea';
      input.addEventListener('input', function () {
        values[id] = input.value;
      });
      getValue = function () {
        return String(values[id] || '').trim();
      };
      box.appendChild(input);
    } else if (type === 'rating') {
      let max = Math.trunc(Number(field.max));
      if (!isFinite(max) || max < 1) max = 5;
      if (max > 10) max = 10;
      const rating = document.createElement('div');
      rating.className = 'kiosk-rating';
      const stars = [];
      for (let i = 1; i <= max; i++) {
        const star = document.createElement('button');
        star.type = 'button';
        star.className = 'kiosk-rating-star';
        star.textContent = '\u2605';
        star.setAttribute('aria-label', String(i));
        star.addEventListener('click', function () {
          values[id] = i;
          for (let j = 0; j < stars.length; j++) {
            stars[j].classList.toggle('selected', j < i);
          }
        });
        stars.push(star);
        rating.appendChild(star);
      }
      getValue = function () {
        return values[id] === undefined ? null : values[id];
      };
      box.appendChild(rating);
    } else if (type === 'choice') {
      const options = Array.isArray(field.options) ? field.options : [];
      const group = document.createElement('div');
      group.className = 'kiosk-choice';
      const optionButtons = [];
      for (let i = 0; i < options.length; i++) {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'kiosk-choice-option';
        option.textContent = String(options[i]);
        option.addEventListener('click', function () {
          values[id] = String(options[i]);
          for (let j = 0; j < optionButtons.length; j++) {
            optionButtons[j].classList.toggle('selected', optionButtons[j] === option);
          }
        });
        optionButtons.push(option);
        group.appendChild(option);
      }
      getValue = function () {
        return values[id] === undefined ? null : values[id];
      };
      box.appendChild(group);
    } else {
      // Unknown field type: plain text input fallback.
      const input = document.createElement('input');
      input.setAttribute('type', 'text');
      input.className = 'kiosk-input';
      input.addEventListener('input', function () {
        values[id] = input.value;
      });
      getValue = function () {
        return String(values[id] || '').trim();
      };
      box.appendChild(input);
    }

    return {
      id: id,
      required: required,
      el: box,
      getValue: getValue,
      setInvalid: function (invalid) {
        box.classList.toggle('kiosk-field-invalid', invalid);
      }
    };
  }

  // Slot type=form: title + fields + submit_text button. On submit:
  // client-side required validation -> onSubmit(form_id, {field_id: value})
  // -> success_text (form replaced) or error message.
  function makeFormElement(content, onSubmit) {
    const submitFn = typeof onSubmit === 'function' ? onSubmit : function () {
      return Promise.resolve({ ok: false, message: 'Отправка недоступна.' });
    };

    const wrap = document.createElement('div');
    wrap.className = 'kiosk-form';

    const titleEl = document.createElement('div');
    titleEl.className = 'kiosk-form-title';
    titleEl.textContent = String(content.title || '');
    wrap.appendChild(titleEl);

    const fields = Array.isArray(content.fields) ? content.fields : [];
    const values = {};
    const controls = [];
    for (let i = 0; i < fields.length; i++) {
      const control = makeFieldControl(fields[i], values);
      controls.push(control);
      wrap.appendChild(control.el);
    }

    const errorEl = document.createElement('div');
    errorEl.className = 'kiosk-form-error';
    wrap.appendChild(errorEl);

    const submitBtn = document.createElement('button');
    submitBtn.type = 'button';
    submitBtn.className = 'kiosk-form-submit';
    submitBtn.textContent = content.submit_text ? String(content.submit_text) : 'Отправить';
    wrap.appendChild(submitBtn);

    submitBtn.addEventListener('click', function () {
      errorEl.textContent = '';
      let valid = true;
      const data = {};
      for (let i = 0; i < controls.length; i++) {
        const control = controls[i];
        const value = control.getValue();
        const invalid = control.required && (value === null || value === undefined || value === '');
        control.setInvalid(invalid);
        if (invalid) valid = false;
        if (value !== null && value !== undefined && value !== '') {
          data[control.id] = value;
        }
      }
      if (!valid) {
        errorEl.textContent = 'Заполните обязательные поля.';
        return;
      }
      const formId = String(content.form_id || '');
      if (!formId) {
        errorEl.textContent = 'Форма не настроена: отсутствует form_id.';
        return;
      }
      submitBtn.disabled = true;
      Promise.resolve(submitFn(formId, data)).then(function (result) {
        submitBtn.disabled = false;
        if (result && result.ok) {
          showFormSuccess(wrap, content);
        } else {
          errorEl.textContent = (result && result.message) ? result.message : 'Не удалось отправить ответы.';
        }
      });
    });

    return wrap;
  }

  // Success: the form is replaced by success_text (contract §3).
  function showFormSuccess(formEl, content) {
    formEl.innerHTML = '';
    const msg = document.createElement('div');
    msg.className = 'kiosk-form-success';
    msg.textContent = content.success_text ? String(content.success_text) : 'Спасибо! Ответы сохранены.';
    formEl.appendChild(msg);
  }

  // POST /api/forms/{form_id}/submit — публичный эндпоинт (§3), без токена.
  function submitFormData(formId, data) {
    if (!window.api || typeof window.api.call !== 'function') {
      return Promise.resolve({ ok: false, message: 'Отправка недоступна.' });
    }
    return window.api
      .call(
        '/api/forms/' + encodeURIComponent(formId) + '/submit',
        'POST',
        { data: data },
        null
      )
      .then(function (result) {
        if (result && result.ok) return { ok: true };
        let message = 'Не удалось отправить ответы.';
        if (result && result.data && typeof result.data.detail === 'string') {
          message = result.data.detail;
        } else if (result && result.error) {
          message = 'Сервер недоступен.';
        }
        return { ok: false, message: message };
      })
      .catch(function () {
        return { ok: false, message: 'Сервер недоступен.' };
      });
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
    } else if (type === 'button') {
      wrapper.appendChild(makeButtonElement(content, handlers));
    } else if (type === 'form') {
      wrapper.appendChild(makeFormElement(content, handlers.onSubmitForm));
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
    submitFormData: submitFormData,
    openExternalUrl: openExternalUrl
  };
})();

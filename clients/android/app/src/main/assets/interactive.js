'use strict';

// Kiosk Manager — Android client interactive slots (FEATURE-interactive-
// screens.md §1 button, §3 form). [Agent: Client-Android] [Phase 7]
//
// Full parity with the Windows client (clients/windows/renderer/
// slot-content.js): button (text + style; goto_preset / open_url) and
// form (text/textarea/rating/choice fields, required validation, submit).
// renderer.html loads this file BEFORE renderer.js; it exposes
// window.KioskInteractive plus the Kotlin-facing globals setApiBase and
// setBackVisible (PresetRenderer calls them via evaluateJavascript).
//
// Navigation (goto_preset) and open_url are delegated to the Kotlin bridge:
//   window.Android.gotoPreset(preset_id) — GET /api/client/preset/{id}
//     under X-Kiosk-Token, screen switch + stack in PresetRenderer;
//   window.Android.goBackScreen()       — back button (stack pop);
//   window.Android.openUrl(url)         — external browser via
//     Intent.ACTION_VIEW (never inside the WebView; http/https only).
//
// Form submission: primary path is fetch() to Config.API_BASE (injected
// via window.setApiBase) — POST /api/forms/{form_id}/submit {data},
// public endpoint, no token. Fallback: the Kotlin Retrofit bridge
// window.Android.submitForm(formId, dataJson, callbackName) for WebView
// environments where the fetch is blocked; the result comes back as
// window[callbackName]('{"ok":true|false}').

// API base injected from Kotlin (Config.apiRoot) on page load.
let kioskApiBase = '';

window.setApiBase = function (base) {
  kioskApiBase = typeof base === 'string' ? base : '';
};

// Back button visibility: driven by PresetRenderer.emit — the goto_preset
// navigation stack lives in Kotlin (FEATURE-interactive-screens.md §1).
window.setBackVisible = function (visible) {
  const backButton = document.getElementById('back-button');
  if (backButton) backButton.hidden = !visible;
};

// Back button click: return to the previous screen via the Kotlin stack.
(function () {
  const backButton = document.getElementById('back-button');
  if (backButton) {
    backButton.addEventListener('click', function () {
      if (window.Android && typeof window.Android.goBackScreen === 'function') {
        window.Android.goBackScreen();
      }
    });
  }
})();

window.KioskInteractive = (function () {

  // ---------- Navigation helpers ----------

  function androidCall(method, arg) {
    if (window.Android && typeof window.Android[method] === 'function') {
      window.Android[method](arg);
    }
  }

  // open_url: only http/https leave the app, and only through the OS
  // external browser; Kotlin re-validates the scheme (hard gate).
  function openExternalUrl(url) {
    if (!url || !/^https?:\/\//i.test(url)) return;
    androidCall('openUrl', url);
  }

  // ---------- Buttons (§1) ----------

  // Slot type=button: text + style (bg/color/radius/font_size). Tap fires
  // the action: goto_preset -> Kotlin loads the target preset; open_url ->
  // external browser. Same structure as the Windows makeButtonElement.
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
        if (presetId) androidCall('gotoPreset', String(presetId));
      } else if (action === 'open_url') {
        openExternalUrl(String(content.url || ''));
      } else if (action === 'goto_page') {
        // Переход между страницами — JS-контроллер (pages.js,
        // FEATURE-pages.md §3). Клик привязан именно к этой кнопке,
        // а не к любому клику по экрану.
        const page = content.page;
        if (
          handlers.onGotoPage &&
          (page === 'next' || typeof page === 'number')
        ) {
          handlers.onGotoPage(page);
        }
      }
    });
    return btn;
  }

  // ---------- Forms (§3) ----------

  // One form field: text -> input, textarea -> textarea, rating -> star
  // buttons 1..max (tap-select), choice -> option buttons (tap-select).
  // Returns { id, required, el, getValue, setInvalid }. Identical to the
  // Windows client's makeFieldControl.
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
  // client-side required validation -> submitFormData(form_id, data) ->
  // success_text (form replaced) or error message.
  function makeFormElement(content) {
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
      Promise.resolve(submitFormData(formId, data)).then(function (result) {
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

  // ---------- Form submission (§3) ----------

  const pendingSubmits = {};
  let submitSeq = 0;

  // Primary path: fetch() to Config.API_BASE (public endpoint, no token).
  function fetchSubmit(formId, data) {
    const url = kioskApiBase + '/api/forms/' + encodeURIComponent(formId) + '/submit';
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: data })
    }).then(function (response) {
      return response.text().catch(function () { return ''; }).then(function (text) {
        let body = null;
        try { body = JSON.parse(text); } catch (_err) { body = null; }
        if (response.ok) return { ok: true };
        let message = 'Не удалось отправить ответы.';
        if (body && typeof body.detail === 'string') message = body.detail;
        return { ok: false, message: message };
      });
    });
  }

  // Fallback path: Kotlin Retrofit bridge (window.Android.submitForm),
  // used when the WebView blocks the fetch. Result via window[callback].
  function bridgeSubmit(formId, data) {
    return new Promise(function (resolve) {
      if (!window.Android || typeof window.Android.submitForm !== 'function') {
        resolve({ ok: false, message: 'Сервер недоступен.' });
        return;
      }
      submitSeq += 1;
      const callbackName = 'kioskFormSubmitResult' + submitSeq;
      pendingSubmits[callbackName] = function (resultJson) {
        delete pendingSubmits[callbackName];
        delete window[callbackName];
        let parsed = null;
        try { parsed = JSON.parse(resultJson); } catch (_err) { parsed = null; }
        if (parsed && parsed.ok) {
          resolve({ ok: true });
        } else {
          resolve({ ok: false, message: 'Сервер отклонил отправку.' });
        }
      };
      window[callbackName] = pendingSubmits[callbackName];
      window.Android.submitForm(formId, JSON.stringify(data), callbackName);
    });
  }

  function submitFormData(formId, data) {
    return fetchSubmit(formId, data).catch(function () {
      return bridgeSubmit(formId, data);
    });
  }

  return {
    makeButtonElement: makeButtonElement,
    makeFormElement: makeFormElement,
    submitFormData: submitFormData,
    openExternalUrl: openExternalUrl
  };
})();

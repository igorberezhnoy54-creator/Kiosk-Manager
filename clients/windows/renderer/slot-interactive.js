'use strict';

// Kiosk Manager — Windows client: интерактивные экраны (слоты button/form).
// Паритет с Android-клиентом (assets/interactive.js) и админкой
// (FEATURE-interactive-screens.md §1, §3; goto_page — FEATURE-pages.md §3).
// Данные — через window.api.call (IPC в главный процесс). Загружается ДО
// slot-content.js; экспортирует window.KioskInteractive.

window.KioskInteractive = (function () {

  // ---------- Buttons (FEATURE-interactive-screens.md §1) ----------

  // Slot type=button: text + style (bg/color/radius/font_size). Tap fires
  // the action: goto_preset -> ctx.onNavigate(preset_id); open_url ->
  // ctx.onOpenUrl(url) (external browser, never inside the WebView);
  // goto_page -> ctx.onGotoPage('next' | number) — переключение страницы
  // текущего пресета (FEATURE-pages.md §3). Клик привязан именно к этой
  // кнопке, а не к любому клику по экрану.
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
      } else if (action === 'goto_page') {
        const page = content.page;
        if (
          typeof handlers.onGotoPage === 'function' &&
          (page === 'next' || typeof page === 'number')
        ) {
          handlers.onGotoPage(page);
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
        star.textContent = '★';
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

  return {
    makeButtonElement: makeButtonElement,
    makeFormElement: makeFormElement,
    submitFormData: submitFormData
  };
})();

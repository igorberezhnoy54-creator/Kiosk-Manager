// Форма интерактивных экранов (kiosk/docs/FEATURE-interactive-screens.md §3).
// Рендер полей: text → input, textarea → textarea, rating → звёзды 1..max,
// choice → кнопки из options.
// Интерактивный режим (веб-вьюер /display): ввод + клиентская валидация
// required + отправка POST /api/forms/{form_id}/submit {data:{field_id:value}}
// (эндпоинт публичный); при успехе — success_text (форма скрывается,
// автосброс через несколько секунд, чтобы киоск можно было использовать
// повторно). При ошибке — сообщение.
// Превью (редактор): поля видны, но отключены — отправка НЕ выполняется,
// чтобы не создавать тестовые ответы.
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import type { FormContent, FormField } from '../types';

type FieldValue = string | number;

const DEFAULT_MAX_RATING = 5;
const MAX_RATING_LIMIT = 10;
// Через SUCCESS_RESET_MS форма автоматически сбрасывается после успеха.
const SUCCESS_RESET_MS = 8_000;

// max для rating: опциональное поле контента (в базовом FormField отсутствует);
// по умолчанию 5, ограничиваем 1..10.
function ratingMax(field: FormField): number {
  const raw = (field as FormField & { max?: unknown }).max;
  const parsed =
    typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : NaN;
  if (Number.isNaN(parsed) || parsed < 1) return DEFAULT_MAX_RATING;
  return Math.min(parsed, MAX_RATING_LIMIT);
}

function fieldValueString(values: Record<string, FieldValue>, id: string): string {
  const value = values[id];
  return typeof value === 'string' ? value : '';
}

export interface DisplayFormProps {
  content: FormContent;
  // true = рантайм-вьюер (ввод + отправка); false = превью редактора.
  interactive: boolean;
}

export default function DisplayForm({ content, interactive }: DisplayFormProps) {
  const fields = Array.isArray(content.fields) ? content.fields : [];
  const [values, setValues] = useState<Record<string, FieldValue>>({});
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);

  // Сброс формы при смене контента (другая форма / перезагрузка слота).
  useEffect(() => {
    setValues({});
    setError(null);
    setSending(false);
    setDone(false);
  }, [content]);

  // Автосброс после успеха: киоск можно снова использовать без вмешательства.
  useEffect(() => {
    if (!done) return undefined;
    const id = window.setTimeout(() => {
      setDone(false);
      setValues({});
    }, SUCCESS_RESET_MS);
    return () => window.clearTimeout(id);
  }, [done]);

  const setValue = (fieldId: string, value: FieldValue) => {
    setValues((prev) => ({ ...prev, [fieldId]: value }));
    setError(null);
  };

  // Успех: показываем success_text вместо формы (контракт §3).
  if (done) {
    const successText =
      typeof content.success_text === 'string' && content.success_text.trim()
        ? content.success_text
        : 'Спасибо! Ваш ответ сохранён.';
    return (
      <div className="display-form display-form-success">
        <div className="display-form-success-text">{successText}</div>
      </div>
    );
  }

  const submit = async () => {
    if (sending || !interactive) return;
    // Клиентская валидация required перед отправкой (контракт §3).
    const data: Record<string, FieldValue> = {};
    const missing: string[] = [];
    for (const field of fields) {
      const value = values[field.id];
      const isEmpty =
        value === undefined ||
        value === null ||
        (typeof value === 'string' && value.trim() === '') ||
        (field.type === 'rating' && !value);
      if (field.required && isEmpty) {
        missing.push(field.label);
      } else if (!isEmpty) {
        data[field.id] = value;
      }
    }
    if (missing.length > 0) {
      setError(`Заполните обязательные поля: ${missing.join(', ')}`);
      return;
    }
    setSending(true);
    setError(null);
    try {
      await api.post(`/forms/${content.form_id}/submit`, { data });
      setDone(true);
    } catch {
      setError(
        'Не удалось отправить форму. Проверьте соединение и попробуйте ещё раз.',
      );
    } finally {
      setSending(false);
    }
  };

  const renderField = (field: FormField) => {
    const value = values[field.id];
    const disabled = !interactive || sending;
    const labelClass = field.required
      ? 'display-form-field display-form-field-required'
      : 'display-form-field';

    if (field.type === 'rating') {
      const max = ratingMax(field);
      const current = typeof value === 'number' ? value : 0;
      return (
        <div className={labelClass} key={field.id}>
          <span className="display-form-label">{field.label}</span>
          <div className="display-form-rating">
            {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
              <button
                key={n}
                type="button"
                className={
                  n <= current
                    ? 'display-form-star display-form-star-active'
                    : 'display-form-star'
                }
                disabled={disabled}
                onClick={() => setValue(field.id, n)}
                aria-label={`${field.label}: ${n}`}
              >
                ★
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (field.type === 'choice') {
      const options = Array.isArray(field.options) ? field.options : [];
      return (
        <div className={labelClass} key={field.id}>
          <span className="display-form-label">{field.label}</span>
          <div className="display-form-choice">
            {options.map((option) => (
              <button
                key={option}
                type="button"
                className={
                  value === option
                    ? 'display-form-choice-btn display-form-choice-btn-active'
                    : 'display-form-choice-btn'
                }
                disabled={disabled}
                onClick={() => setValue(field.id, option)}
              >
                {option}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (field.type === 'textarea') {
      return (
        <label className={labelClass} key={field.id}>
          <span className="display-form-label">{field.label}</span>
          <textarea
            className="display-form-textarea"
            value={fieldValueString(values, field.id)}
            disabled={disabled}
            onChange={(e) => setValue(field.id, e.target.value)}
          />
        </label>
      );
    }

    // text (и неизвестные типы — как text).
    return (
      <label className={labelClass} key={field.id}>
        <span className="display-form-label">{field.label}</span>
        <input
          className="display-form-input"
          type="text"
          value={fieldValueString(values, field.id)}
          disabled={disabled}
          onChange={(e) => setValue(field.id, e.target.value)}
        />
      </label>
    );
  };

  const submitText =
    typeof content.submit_text === 'string' && content.submit_text.trim()
      ? content.submit_text
      : 'Отправить';

  return (
    <div className="display-form">
      {typeof content.title === 'string' && content.title.trim() && (
        <div className="display-form-title">{content.title}</div>
      )}
      <div className="display-form-fields">
        {fields.map((field) => renderField(field))}
      </div>
      {error && <div className="display-form-error">{error}</div>}
      <button
        type="button"
        className="display-form-submit"
        disabled={disabledSubmit(interactive, sending)}
        onClick={submit}
      >
        {sending ? 'Отправка…' : submitText}
      </button>
    </div>
  );
}

function disabledSubmit(interactive: boolean, sending: boolean): boolean {
  // В превью редактора отправка отключена (контракт §3).
  return !interactive || sending;
}
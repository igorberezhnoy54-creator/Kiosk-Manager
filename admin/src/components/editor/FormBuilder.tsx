// Конструктор слота-формы (kiosk/docs/FEATURE-interactive-screens.md §3):
// заголовок формы, тексты кнопки отправки и сообщения об успехе, а также
// пооперационный билдер полей (type/label/required/options). Источник
// истины — content слота: любое изменение сразу уходит наружу через
// onChange(patch) (паттерн WidgetSlotConfig). form_id стабилен: генерится
// при создании слота (defaultSlotContent('form')); здесь есть подстраховка
// на случай legacy-контента без form_id.
import { useEffect, useRef } from 'react';
import {
  Button,
  Input,
  Select,
  Space,
  Switch,
  Typography,
} from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import type { FormField, FormFieldType, Slot } from '../../types';
import '../../styles/panels.css';

interface FormBuilderProps {
  slot: Slot;
  onChange: (patch: Record<string, unknown>) => void;
}

const FIELD_TYPE_OPTIONS: { value: FormFieldType; label: string }[] = [
  { value: 'text', label: 'Текст (строка)' },
  { value: 'textarea', label: 'Текст (многострочный)' },
  { value: 'rating', label: 'Оценка (1–5)' },
  { value: 'choice', label: 'Варианты ответа' },
];

/** Стабильный идентификатор (crypto.randomUUID с запасным вариантом). */
function genId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Внутреннее представление поля: options всегда массив (для choice). */
interface DraftField {
  id: string;
  type: FormFieldType;
  label: string;
  required: boolean;
  options: string[];
}

function parseFields(raw: unknown): DraftField[] {
  if (!Array.isArray(raw)) return [];
  const fields: DraftField[] = [];
  for (const item of raw) {
    const obj = (item ?? {}) as Record<string, unknown>;
    const rawType = obj.type;
    const type: FormFieldType =
      rawType === 'textarea' || rawType === 'rating' || rawType === 'choice'
        ? rawType
        : 'text';
    fields.push({
      id: typeof obj.id === 'string' ? obj.id : '',
      type,
      label: typeof obj.label === 'string' ? obj.label : '',
      required: obj.required === true,
      options: Array.isArray(obj.options)
        ? obj.options.map((option) => String(option))
        : [],
    });
  }
  return fields;
}

/** Draft → FormField для payload (у полей без id генерим стабильный при
 *  первом сохранении; options — только у choice, иначе null по контракту). */
function toPayloadField(field: DraftField): FormField {
  return {
    id: field.id || genId(),
    type: field.type,
    label: field.label,
    required: field.required,
    options: field.type === 'choice' ? field.options : null,
  };
}

export default function FormBuilder({ slot, onChange }: FormBuilderProps) {
  const content = slot.content;
  const fields = parseFields(content.fields);

  // Подстраховка form_id: legacy-контент или слот без uuid — генерим один раз.
  const hasFormId =
    typeof content.form_id === 'string' && content.form_id.trim() !== '';
  const formIdFixFired = useRef(false);
  useEffect(() => {
    if (hasFormId || formIdFixFired.current) return;
    formIdFixFired.current = true;
    onChange({ form_id: genId() });
    // onChange стабилен в рамках выбранного слота (Inspector передаёт
    // колбэк на slotId); повторные вызовы блокирует formIdFixFired.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasFormId]);

  const title = typeof content.title === 'string' ? content.title : '';
  const submitText =
    typeof content.submit_text === 'string' ? content.submit_text : 'Отправить';
  const successText =
    typeof content.success_text === 'string'
      ? content.success_text
      : 'Спасибо! Ваш ответ сохранён.';

  const emitFields = (next: DraftField[]) => {
    onChange({ fields: next.map(toPayloadField) });
  };

  const updateField = (index: number, patch: Partial<DraftField>) => {
    emitFields(fields.map((field, i) => (i === index ? { ...field, ...patch } : field)));
  };

  const addField = () => {
    emitFields([
      ...fields,
      { id: '', type: 'text', label: '', required: false, options: [] },
    ]);
  };

  const removeField = (index: number) => {
    emitFields(fields.filter((_, i) => i !== index));
  };

  const moveField = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= fields.length) return;
    const next = fields.slice();
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    emitFields(next);
  };

  const updateOption = (
    fieldIndex: number,
    optionIndex: number,
    value: string,
  ) => {
    const next = fields.map((field, fi) =>
      fi !== fieldIndex
        ? field
        : {
            ...field,
            options: field.options.map((option, oi) =>
              oi === optionIndex ? value : option,
            ),
          },
    );
    emitFields(next);
  };

  const addOption = (fieldIndex: number) => {
    const next = fields.map((field, fi) =>
      fi !== fieldIndex ? field : { ...field, options: [...field.options, ''] },
    );
    emitFields(next);
  };

  const removeOption = (fieldIndex: number, optionIndex: number) => {
    const next = fields.map((field, fi) =>
      fi !== fieldIndex
        ? field
        : {
            ...field,
            options: field.options.filter((_, oi) => oi !== optionIndex),
          },
    );
    emitFields(next);
  };

  const titleMissing = title.trim() === '';
  const noFields = fields.length === 0;

  return (
    <Space direction="vertical" size="small" style={{ width: '100%' }}>
      <div>
        <span className="config-field-label">Заголовок формы</span>
        <Input
          placeholder="Например: Оценка обслуживания"
          value={title}
          onChange={(event) => onChange({ title: event.target.value })}
        />
        {titleMissing && (
          <Typography.Text type="danger" className="config-field-hint">
            Заголовок обязателен — форма без него не сохранится.
          </Typography.Text>
        )}
      </div>

      <div>
        <span className="config-field-label">Текст кнопки отправки</span>
        <Input
          value={submitText}
          onChange={(event) => onChange({ submit_text: event.target.value })}
        />
      </div>

      <div>
        <span className="config-field-label">Сообщение после отправки</span>
        <Input
          value={successText}
          onChange={(event) => onChange({ success_text: event.target.value })}
        />
      </div>

      <Typography.Text strong>Поля формы</Typography.Text>

      <div className="form-builder-fields">
        {fields.map((field, index) => (
          <div key={`${field.id || 'field'}-${index}`} className="form-field-block">
            <div className="form-field-header">
              <Select<FormFieldType>
                style={{ flex: 1, minWidth: 0 }}
                value={field.type}
                options={FIELD_TYPE_OPTIONS}
                onChange={(value) => updateField(index, { type: value })}
              />
              <Space size={2}>
                <Button
                  size="small"
                  type="text"
                  icon={<ArrowUpOutlined />}
                  disabled={index === 0}
                  onClick={() => moveField(index, -1)}
                />
                <Button
                  size="small"
                  type="text"
                  icon={<ArrowDownOutlined />}
                  disabled={index === fields.length - 1}
                  onClick={() => moveField(index, 1)}
                />
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() => removeField(index)}
                />
              </Space>
            </div>

            <Input
              placeholder={`Подпись поля №${index + 1} (обязательно)`}
              value={field.label}
              onChange={(event) =>
                updateField(index, { label: event.target.value })
              }
            />
            {field.label.trim() === '' && (
              <Typography.Text type="danger" className="config-field-hint">
                Подпись поля обязательна.
              </Typography.Text>
            )}

            <Space size={6} style={{ marginTop: 8 }}>
              <Switch
                size="small"
                checked={field.required}
                onChange={(checked) =>
                  updateField(index, { required: checked })
                }
              />
              <span>Обязательное поле</span>
            </Space>

            {field.type === 'choice' && (
              <div className="form-field-options">
                {field.options.map((option, optionIndex) => (
                  <div
                    key={optionIndex}
                    className="form-field-option-row"
                  >
                    <Input
                      style={{ flex: 1, minWidth: 0 }}
                      placeholder={`Вариант ${optionIndex + 1}`}
                      value={option}
                      onChange={(event) =>
                        updateOption(index, optionIndex, event.target.value)
                      }
                    />
                    <Button
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => removeOption(index, optionIndex)}
                    />
                  </div>
                ))}
                <Button
                  size="small"
                  icon={<PlusOutlined />}
                  onClick={() => addOption(index)}
                >
                  Добавить вариант
                </Button>
                {field.options.every((option) => option.trim() === '') && (
                  <Typography.Text type="danger" className="config-field-hint">
                    Добавьте хотя бы один непустой вариант ответа.
                  </Typography.Text>
                )}
              </div>
            )}
          </div>
        ))}

        {noFields && (
          <Typography.Text type="danger" className="config-field-hint">
            Форма без полей не сохранится — добавьте хотя бы одно поле.
          </Typography.Text>
        )}
      </div>

      <Button icon={<PlusOutlined />} onClick={addField}>
        Добавить поле
      </Button>

      <Typography.Text type="secondary" className="config-field-hint">
        Ответы хранятся по stable form_id: {hasFormId ? String(content.form_id).slice(0, 8) + '…' : 'будет сгенерирован'}.
      </Typography.Text>
    </Space>
  );
}
// Конфигуратор слота-кнопки (kiosk/docs/FEATURE-interactive-screens.md §1):
// надпись кнопки, действие (открыть URL / перейти к пресету) и стиль
// (фон/цвет/скругление/шрифт). Изменения применяются через onChange(patch) —
// тот же паттерн, что у WidgetSlotConfig/SlotContentForm; значения складываются
// в content слота (ButtonContent из types.ts).
import { useQuery } from '@tanstack/react-query';
import { Input, InputNumber, Select, Space, Typography } from 'antd';
import { api } from '../../api/client';
import type { ButtonStyle, Preset, Slot } from '../../types';
import '../../styles/panels.css';

interface ButtonConfigProps {
  slot: Slot;
  onChange: (patch: Record<string, unknown>) => void;
  // Страницы текущего пресета (FEATURE-pages.md) — цели для goto_page.
  pages?: { name: string }[];
}

type ActionType = 'open_url' | 'goto_preset' | 'goto_page';

const ACTION_OPTIONS: { value: ActionType; label: string }[] = [
  { value: 'open_url', label: 'Открыть ссылку (URL)' },
  { value: 'goto_preset', label: 'Перейти к экрану (пресету)' },
  { value: 'goto_page', label: 'Перейти к странице (внутри пресета)' },
];

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

export default function ButtonConfig({
  slot,
  onChange,
  pages = [],
}: ButtonConfigProps) {
  const content = slot.content;

  // Список пресетов для goto_preset — общий queryKey с 페이지 Presets.
  const presetsQuery = useQuery({
    queryKey: ['presets'],
    queryFn: async () => (await api.get<Preset[]>('/presets')).data,
  });

  const text = asString(content.text);
  const rawAction = content.action_type;
  const actionType: ActionType =
    rawAction === 'goto_preset'
      ? 'goto_preset'
      : rawAction === 'goto_page'
        ? 'goto_page'
        : 'open_url';
  const url = asString(content.url);
  const presetId = asString(content.preset_id);
  // Цель goto_page: 'next' (следующая, с последней — возврат к первой)
  // или номер страницы (0-based).
  const pageTarget: 'next' | number =
    content.page === 'next' || typeof content.page === 'number'
      ? (content.page as 'next' | number)
      : 'next';

  const style: ButtonStyle =
    typeof content.style === 'object' && content.style !== null
      ? (content.style as ButtonStyle)
      : {};

  // Стиль необязателен: пустое значение убирает ключ из payload
  // (undefined сериализуется в JSON как отсутствие поля).
  const patchStyle = (patch: Partial<ButtonStyle>) => {
    onChange({ style: { ...style, ...patch } });
  };

  const presets = presetsQuery.data ?? [];
  const presetOptions = presets.map((p) => ({ value: p.id, label: p.name }));
  if (presetId && !presets.some((p) => p.id === presetId)) {
    // Пресет из сохранённого слота удалён — всё равно показываем выбор.
    presetOptions.unshift({ value: presetId, label: 'Пресет удалён' });
  }

  const textMissing = text.trim() === '';
  const urlMissing = actionType === 'open_url' && url.trim() === '';
  const presetMissing = actionType === 'goto_preset' && presetId === '';

  return (
    <Space direction="vertical" size="small" style={{ width: '100%' }}>
      <div>
        <span className="config-field-label">Надпись кнопки</span>
        <Input
          placeholder="Например: Подробнее"
          value={text}
          onChange={(event) => onChange({ text: event.target.value })}
        />
        {textMissing && (
          <Typography.Text type="danger" className="config-field-hint">
            Надпись обязательна — без неё кнопка не сохранится.
          </Typography.Text>
        )}
      </div>

      <div>
        <span className="config-field-label">Действие при нажатии</span>
        <Select<ActionType>
          style={{ width: '100%' }}
          value={actionType}
          options={ACTION_OPTIONS}
          onChange={(value) => onChange({ action_type: value })}
        />
      </div>

      {actionType === 'open_url' && (
        <div>
          <span className="config-field-label">URL</span>
          <Input
            placeholder="https://example.com"
            value={url}
            onChange={(event) => onChange({ url: event.target.value })}
          />
          {urlMissing && (
            <Typography.Text type="danger" className="config-field-hint">
              Укажите URL — он обязателен для действия «Открыть ссылку».
            </Typography.Text>
          )}
        </div>
      )}

      {actionType === 'goto_preset' && (
        <div>
          <span className="config-field-label">Целевой пресет (экран)</span>
          <Select
            style={{ width: '100%' }}
            placeholder="Выберите пресет"
            loading={presetsQuery.isFetching}
            value={presetId || undefined}
            options={presetOptions}
            onChange={(value: string) => onChange({ preset_id: value || null })}
          />
          {presetMissing && (
            <Typography.Text type="danger" className="config-field-hint">
              Выберите пресет — он обязателен для перехода между экранами.
            </Typography.Text>
          )}
        </div>
      )}

      {actionType === 'goto_page' && (
        <div>
          <span className="config-field-label">Целевая страница</span>
          <Select<'next' | number>
            style={{ width: '100%' }}
            value={pageTarget}
            options={[
              {
                value: 'next' as const,
                label: 'Следующая (с последней — возврат к первой)',
              },
              ...pages.map((page, index) => ({
                value: index as number,
                label: `Страница ${index + 1}${page.name ? `: ${page.name}` : ''}`,
              })),
            ]}
            onChange={(value) => onChange({ page: value })}
          />
          <Typography.Text type="secondary" className="config-field-hint">
            Кнопка переключает страницу текущего пресета по клику именно
            на себя (не по любому клику по экрану).
          </Typography.Text>
        </div>
      )}

      <div>
        <span className="config-field-label">Стиль (необязательно)</span>
        <Space direction="vertical" size={6} style={{ width: '100%' }}>
          <Space wrap>
            <Space size={4}>
              <span>Фон:</span>
              <input
                type="color"
                className="config-color-swatch"
                value={isHexColor(style.bg) ? style.bg : '#ffffff'}
                onChange={(event) => patchStyle({ bg: event.target.value })}
              />
              <Input
                style={{ width: 100 }}
                placeholder="#rrggbb"
                value={typeof style.bg === 'string' ? style.bg : ''}
                onChange={(event) =>
                  patchStyle({ bg: event.target.value || undefined })
                }
              />
            </Space>
            <Space size={4}>
              <span>Цвет текста:</span>
              <input
                type="color"
                className="config-color-swatch"
                value={isHexColor(style.color) ? style.color : '#000000'}
                onChange={(event) => patchStyle({ color: event.target.value })}
              />
              <Input
                style={{ width: 100 }}
                placeholder="#rrggbb"
                value={typeof style.color === 'string' ? style.color : ''}
                onChange={(event) =>
                  patchStyle({ color: event.target.value || undefined })
                }
              />
            </Space>
          </Space>
          <Space wrap>
            <Space size={4}>
              <span>Скругление:</span>
              <InputNumber
                style={{ width: 100 }}
                min={0}
                max={200}
                placeholder="px"
                addonAfter="px"
                value={typeof style.radius === 'number' ? style.radius : null}
                onChange={(value) =>
                  patchStyle({ radius: value ?? undefined })
                }
              />
            </Space>
            <Space size={4}>
              <span>Шрифт:</span>
              <InputNumber
                style={{ width: 100 }}
                min={8}
                max={200}
                placeholder="px"
                addonAfter="px"
                value={typeof style.font_size === 'number' ? style.font_size : null}
                onChange={(value) =>
                  patchStyle({ font_size: value ?? undefined })
                }
              />
            </Space>
          </Space>
        </Space>
      </div>
    </Space>
  );
}
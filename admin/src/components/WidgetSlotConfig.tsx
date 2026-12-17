// Конфигуратор содержимого виджет-слотов пресета (clock/ticker/countdown/
// slideshow/menu). См. kiosk/docs/FEATURE-widgets-menu.md §1.
// Изменения применяются через onChange(patch) — как в SlotContentForm.
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  DatePicker,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
} from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api/client';
import type { MediaItem, Slot } from '../types';

interface WidgetSlotConfigProps {
  slot: Slot;
  onChange: (patch: Record<string, unknown>) => void;
  media?: MediaItem[];
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function ClockConfig({
  content,
  onChange,
}: {
  content: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Space wrap>
        <Select
          style={{ width: 130 }}
          value={asString(content.format, '24h') === '12h' ? '12h' : '24h'}
          options={[
            { value: '24h', label: 'Формат 24ч' },
            { value: '12h', label: 'Формат 12ч' },
          ]}
          onChange={(format: '24h' | '12h') => onChange({ format })}
        />
        <Space>
          <Switch
            size="small"
            checked={asBool(content.show_seconds, false)}
            onChange={(checked) => onChange({ show_seconds: checked })}
          />
          <span>Секунды</span>
        </Space>
        <Space>
          <Switch
            size="small"
            checked={asBool(content.show_date, true)}
            onChange={(checked) => onChange({ show_date: checked })}
          />
          <span>Показывать дату</span>
        </Space>
      </Space>
    </Space>
  );
}

function TickerConfig({
  content,
  onChange,
}: {
  content: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const texts = Array.isArray(content.texts)
    ? content.texts.map((t) => (typeof t === 'string' ? t : String(t ?? '')))
    : [''];
  const speed = asNumber(content.speed, 20);

  const setText = (index: number, value: string) => {
    const next = texts.slice();
    next[index] = value;
    onChange({ texts: next });
  };
  const addText = () => onChange({ texts: [...texts, ''] });
  const removeText = (index: number) =>
    onChange({ texts: texts.filter((_, i) => i !== index) });

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      {texts.map((text, index) => (
        <div
          key={index}
          style={{ display: 'flex', gap: 6, width: '100%', alignItems: 'center' }}
        >
          <Input
            style={{ flex: 1, minWidth: 0 }}
            placeholder={`Строка ${index + 1}`}
            value={text}
            onChange={(e) => setText(index, e.target.value)}
          />
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => removeText(index)}
          />
        </div>
      ))}
      {texts.length === 0 && (
        <span style={{ color: '#ff4d4f' }}>
          Добавьте хотя бы одну строку текста.
        </span>
      )}
      <Space wrap>
        <Button size="small" icon={<PlusOutlined />} onClick={addText}>
          Добавить строку
        </Button>
        <span>Скорость (секунд на цикл):</span>
        <InputNumber
          min={1}
          max={600}
          value={speed}
          onChange={(value) => onChange({ speed: value ?? 20 })}
        />
      </Space>
    </Space>
  );
}

function CountdownConfig({
  content,
  onChange,
}: {
  content: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const targetRaw = asString(content.target);
  const targetDate =
    targetRaw && dayjs(targetRaw).isValid() ? dayjs(targetRaw) : null;

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Space direction="vertical">
        <span>Дата и время окончания (обязательно):</span>
        <DatePicker
          showTime
          style={{ width: '100%' }}
          value={targetDate}
          onChange={(date) =>
            onChange({ target: date ? date.toISOString() : '' })
          }
        />
      </Space>
      <Input
        placeholder="Подпись над таймером (необязательно)"
        value={asString(content.label)}
        onChange={(e) => onChange({ label: e.target.value })}
      />
      <Input
        placeholder="Текст после истечения"
        value={asString(content.finished_text, 'Время вышло!')}
        onChange={(e) => onChange({ finished_text: e.target.value })}
      />
    </Space>
  );
}

function SlideshowConfig({
  content,
  onChange,
  media,
}: {
  content: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
  media?: MediaItem[];
}) {
  const mediaIds = Array.isArray(content.media_ids)
    ? content.media_ids.map((id) => String(id))
    : [];
  const intervalSec = asNumber(content.interval_sec, 5);
  const imageMedia = (media ?? []).filter((m) =>
    m.mime_type.startsWith('image/'),
  );

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Select
        mode="multiple"
        style={{ width: '100%' }}
        placeholder="Выберите изображения для слайд-шоу"
        loading={media === undefined}
        value={mediaIds}
        options={imageMedia.map((m) => ({
          value: m.id,
          label: m.original_name,
        }))}
        onChange={(ids: string[]) => onChange({ media_ids: ids })}
      />
      <Space wrap>
        <span>Интервал (секунд на слайд):</span>
        <InputNumber
          min={1}
          max={3600}
          value={intervalSec}
          onChange={(value) => onChange({ interval_sec: value ?? 5 })}
        />
      </Space>
    </Space>
  );
}

function MenuConfig({
  content,
  onChange,
}: {
  content: Record<string, unknown>;
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const categoriesQuery = useQuery({
    queryKey: ['menu-categories'],
    queryFn: async () => (await api.get<string[]>('/menu-items/categories')).data,
  });

  const category =
    typeof content.category === 'string' ? content.category : null;
  const categories = categoriesQuery.data ?? [];
  const options = categories.map((c) => ({ value: c, label: c }));
  if (category && !categories.includes(category)) {
    // Категория из сохранённого слота удалена из блюд — всё равно показываем.
    options.unshift({ value: category, label: category });
  }
  options.unshift({ value: '', label: 'Все категории' });

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Space wrap>
        <span>Категория:</span>
        <Select
          style={{ width: 220 }}
          value={category ?? ''}
          loading={categoriesQuery.isFetching}
          options={options}
          onChange={(value: string) => onChange({ category: value || null })}
        />
      </Space>
      <Space wrap>
        <Space>
          <Switch
            size="small"
            checked={asBool(content.show_images, true)}
            onChange={(checked) => onChange({ show_images: checked })}
          />
          <span>Показывать фото блюд</span>
        </Space>
        <span>Колонок сетки:</span>
        <InputNumber
          min={1}
          max={6}
          value={asNumber(content.columns, 2)}
          onChange={(value) => onChange({ columns: value ?? 2 })}
        />
      </Space>
    </Space>
  );
}

export default function WidgetSlotConfig({
  slot,
  onChange,
  media,
}: WidgetSlotConfigProps) {
  const content = slot.content;

  switch (slot.type) {
    case 'clock':
      return <ClockConfig content={content} onChange={onChange} />;
    case 'ticker':
      return <TickerConfig content={content} onChange={onChange} />;
    case 'countdown':
      return <CountdownConfig content={content} onChange={onChange} />;
    case 'slideshow':
      return (
        <SlideshowConfig content={content} onChange={onChange} media={media} />
      );
    case 'menu':
      return <MenuConfig content={content} onChange={onChange} />;
    default:
      return null;
  }
}
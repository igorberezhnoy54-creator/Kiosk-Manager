import { Input, Select, Space, Switch } from 'antd';
import type { Slot } from '../types';
import MediaPicker from './MediaPicker';

interface SlotContentFormProps {
  slot: Slot;
  onChange: (patch: Record<string, unknown>) => void;
}

export default function SlotContentForm({ slot, onChange }: SlotContentFormProps) {
  const content = slot.content;

  switch (slot.type) {
    case 'url':
      return (
        <Input
          placeholder="https://example.com"
          value={String(content.url ?? '')}
          onChange={(e) => onChange({ url: e.target.value })}
        />
      );
    case 'image':
      return (
        <MediaPicker
          value={String(content.media_id ?? '') || null}
          onChange={(mediaId) => onChange({ media_id: mediaId ?? '' })}
        />
      );
    case 'video':
      return (
        <Space direction="vertical" style={{ width: '100%' }}>
          <MediaPicker
            value={String(content.media_id ?? '') || null}
            onChange={(mediaId) => onChange({ media_id: mediaId ?? '' })}
          />
          <Space wrap>
            <Space>
              <Switch
                size="small"
                checked={content.loop !== false}
                onChange={(checked) => onChange({ loop: checked })}
              />
              <span>Повтор</span>
            </Space>
            <Space>
              <Switch
                size="small"
                checked={content.mute !== false}
                onChange={(checked) => onChange({ mute: checked })}
              />
              <span>Без звука</span>
            </Space>
          </Space>
        </Space>
      );
    case 'text':
      return (
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input.TextArea
            rows={3}
            placeholder="Текст для отображения"
            value={String(content.text ?? '')}
            onChange={(e) => onChange({ text: e.target.value })}
          />
          <Space wrap>
            <Select
              style={{ width: 110 }}
              value={String(content.size ?? 'md')}
              options={[
                { value: 'xl', label: 'Размер XL' },
                { value: 'lg', label: 'Размер LG' },
                { value: 'md', label: 'Размер MD' },
                { value: 'sm', label: 'Размер SM' },
              ]}
              onChange={(size: string) => onChange({ size })}
            />
            <Select
              style={{ width: 150 }}
              value={String(content.align ?? 'center')}
              options={[
                { value: 'left', label: 'По левому краю' },
                { value: 'center', label: 'По центру' },
                { value: 'right', label: 'По правому краю' },
              ]}
              onChange={(align: string) => onChange({ align })}
            />
          </Space>
        </Space>
      );
    case 'html':
      return (
        <Input.TextArea
          rows={8}
          placeholder="<div>HTML-код</div>"
          value={String(content.html ?? '')}
          onChange={(e) => onChange({ html: e.target.value })}
        />
      );
    default:
      return null;
  }
}
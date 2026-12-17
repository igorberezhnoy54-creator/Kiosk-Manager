// Палитра элементов редактора пресетов: кнопки добавления слотов каждого
// типа (FEATURE-freeform-editor.md §4). Новый элемент появляется в центре
// канваса с контентом по умолчанию (defaultSlotContent).
import { Button, Card, Space, Typography } from 'antd';
import type { SlotType } from '../../types';
import { SLOT_TYPE_LABEL } from '../../utils/format';
import { WIDGET_TYPES } from './layout';

const CONTENT_TYPES: SlotType[] = ['text', 'image', 'video', 'url', 'html'];
// Интерактивные элементы (FEATURE-interactive-screens.md §1, §3).
const INTERACTIVE_TYPES: SlotType[] = ['button', 'form'];

interface ElementPaletteProps {
  onAdd: (type: SlotType) => void;
}

function PaletteButtons({
  types,
  onAdd,
}: {
  types: SlotType[];
  onAdd: (type: SlotType) => void;
}) {
  return (
    <div className="element-palette-buttons">
      {types.map((type) => (
        <Button key={type} size="small" onClick={() => onAdd(type)}>
          {SLOT_TYPE_LABEL[type]}
        </Button>
      ))}
    </div>
  );
}

export default function ElementPalette({ onAdd }: ElementPaletteProps) {
  return (
    <Card size="small" title="Элементы">
      <Space direction="vertical" size="small" style={{ width: '100%' }}>
        <Typography.Text type="secondary">
          Добавьте элемент на канвас
        </Typography.Text>
        <PaletteButtons types={CONTENT_TYPES} onAdd={onAdd} />
        <Typography.Text type="secondary">Виджеты</Typography.Text>
        <PaletteButtons types={WIDGET_TYPES} onAdd={onAdd} />
        <Typography.Text type="secondary">Интерактивные</Typography.Text>
        <PaletteButtons types={INTERACTIVE_TYPES} onAdd={onAdd} />
      </Space>
    </Card>
  );
}

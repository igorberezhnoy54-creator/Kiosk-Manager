// Инспектор свойств выбранного элемента канваса (FEATURE-freeform-editor.md §4):
// X/Y/W/H (%, InputNumber), z-порядок (наверх/вниз/вперёд/назад), удаление
// и конфигурация контента по типу — переиспользуются SlotContentForm
// (url/image/video/text/html) и WidgetSlotConfig (виджеты).
import {
  Button,
  Card,
  Divider,
  InputNumber,
  Space,
  Tooltip,
  Typography,
} from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CopyOutlined,
  DeleteOutlined,
  VerticalAlignBottomOutlined,
  VerticalAlignTopOutlined,
} from '@ant-design/icons';
import type { MediaItem, Slot } from '../../types';
import { SLOT_TYPE_LABEL } from '../../utils/format';
import SlotContentForm from '../SlotContentForm';
import WidgetSlotConfig from '../WidgetSlotConfig';
import ButtonConfig from './ButtonConfig';
import FormBuilder from './FormBuilder';
import { WIDGET_TYPES, alignSlotToCanvas } from './layout';
import type { AlignDirection, GeometryPatch, LayerAction } from './layout';

interface InspectorProps {
  slot: Slot | null;
  media?: MediaItem[];
  onPatchGeometry: (slotId: string, patch: GeometryPatch) => void;
  onPatchContent: (slotId: string, patch: Record<string, unknown>) => void;
  onLayerAction: (slotId: string, action: LayerAction) => void;
  onDuplicate: (slotId: string) => void;
  onDelete: (slotId: string) => void;
  // Страницы пресета — цели для действия кнопки goto_page (FEATURE-pages.md).
  pages?: { name: string }[];
}

/** Кнопки выравнивания по канвасу (v1.1.1). */
const ALIGN_OPTIONS: {
  direction: AlignDirection;
  label: string;
  hint: string;
}[] = [
  { direction: 'left', label: 'Левый край', hint: 'Прижать к левому краю канваса' },
  { direction: 'center-x', label: 'Центр по X', hint: 'По горизонтали — по центру' },
  { direction: 'right', label: 'Правый край', hint: 'Прижать к правому краю канваса' },
  { direction: 'top', label: 'Верх', hint: 'Прижать к верхнему краю канваса' },
  { direction: 'center-y', label: 'Центр по Y', hint: 'По вертикали — по центру' },
  { direction: 'bottom', label: 'Низ', hint: 'Прижать к нижнему краю канваса' },
];

function GeometryField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  onChange: (value: number) => void;
}) {
  return (
    <Space size={4}>
      <Typography.Text style={{ width: 64 }}>{label}</Typography.Text>
      <InputNumber
        style={{ width: 90 }}
        min={min}
        max={100}
        step={1}
        value={value}
        onChange={(next) => onChange(typeof next === 'number' ? next : min)}
        addonAfter="%"
      />
    </Space>
  );
}

export default function Inspector({
  slot,
  media,
  onPatchGeometry,
  onPatchContent,
  onLayerAction,
  onDuplicate,
  onDelete,
  pages,
}: InspectorProps) {
  if (!slot || !slot.id) {
    return (
      <Card size="small" title="Свойства">
        <Typography.Text type="secondary">
          Выберите элемент на канвасе, чтобы изменить его позицию, размер и
          содержимое.
        </Typography.Text>
      </Card>
    );
  }

  const slotId = slot.id;

  return (
    <Card size="small" title={`Свойства: ${SLOT_TYPE_LABEL[slot.type]}`}>
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <div className="inspector-geometry">
          <GeometryField
            label="X"
            value={Math.round((slot.x ?? 0) * 10) / 10}
            min={0}
            onChange={(value) => onPatchGeometry(slotId, { x: value })}
          />
          <GeometryField
            label="Y"
            value={Math.round((slot.y ?? 0) * 10) / 10}
            min={0}
            onChange={(value) => onPatchGeometry(slotId, { y: value })}
          />
          <GeometryField
            label="Ширина"
            value={Math.round((slot.width ?? 0) * 10) / 10}
            min={5}
            onChange={(value) => onPatchGeometry(slotId, { width: value })}
          />
          <GeometryField
            label="Высота"
            value={Math.round((slot.height ?? 0) * 10) / 10}
            min={5}
            onChange={(value) => onPatchGeometry(slotId, { height: value })}
          />
        </div>

        <Space wrap size={4}>
          <Typography.Text type="secondary" style={{ width: '100%' }}>
            Выравнивание по канвасу:
          </Typography.Text>
          {ALIGN_OPTIONS.map((option) => (
            <Tooltip key={option.direction} title={option.hint}>
              <Button
                size="small"
                onClick={() =>
                  onPatchGeometry(
                    slotId,
                    alignSlotToCanvas(slot, option.direction),
                  )
                }
              >
                {option.label}
              </Button>
            </Tooltip>
          ))}
        </Space>

        <Space wrap>
          <Typography.Text type="secondary">Слой:</Typography.Text>
          <Tooltip title="Наверх">
            <Button
              size="small"
              icon={<VerticalAlignTopOutlined />}
              onClick={() => onLayerAction(slotId, 'top')}
            />
          </Tooltip>
          <Tooltip title="Вперёд (выше соседа)">
            <Button
              size="small"
              icon={<ArrowUpOutlined />}
              onClick={() => onLayerAction(slotId, 'forward')}
            />
          </Tooltip>
          <Tooltip title="Назад (ниже соседа)">
            <Button
              size="small"
              icon={<ArrowDownOutlined />}
              onClick={() => onLayerAction(slotId, 'backward')}
            />
          </Tooltip>
          <Tooltip title="Вниз">
            <Button
              size="small"
              icon={<VerticalAlignBottomOutlined />}
              onClick={() => onLayerAction(slotId, 'bottom')}
            />
          </Tooltip>
        </Space>

        <Space wrap>
          <Button
            size="small"
            icon={<CopyOutlined />}
            onClick={() => onDuplicate(slotId)}
          >
            Дублировать
          </Button>
          <Button
            danger
            size="small"
            icon={<DeleteOutlined />}
            onClick={() => onDelete(slotId)}
          >
            Удалить элемент
          </Button>
        </Space>

        <Divider style={{ margin: '4px 0' }} />

        {WIDGET_TYPES.includes(slot.type) ? (
          <WidgetSlotConfig
            slot={slot}
            onChange={(patch) => onPatchContent(slotId, patch)}
            media={media}
          />
        ) : slot.type === 'button' ? (
          // Интерактивные экраны (FEATURE-interactive-screens.md §1):
          <ButtonConfig
            slot={slot}
            onChange={(patch) => onPatchContent(slotId, patch)}
            pages={pages}
          />
        ) : slot.type === 'form' ? (
          // Интерактивные экраны (FEATURE-interactive-screens.md §3):
          <FormBuilder
            slot={slot}
            onChange={(patch) => onPatchContent(slotId, patch)}
          />
        ) : (
          <SlotContentForm
            slot={slot}
            onChange={(patch) => onPatchContent(slotId, patch)}
          />
        )}
      </Space>
    </Card>
  );
}

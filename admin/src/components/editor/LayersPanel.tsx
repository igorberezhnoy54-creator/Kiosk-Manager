// Список слоёв редактора: элементы в порядке z_index (сверху — самый
// верхний слой). Клик — выделение элемента; кнопки вверх/вниз меняют
// z-порядок (FEATURE-freeform-editor.md §4, опциональный блок «Слои»).
import { Button, Card, Space, Typography } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined } from '@ant-design/icons';
import type { Slot } from '../../types';
import { SLOT_TYPE_LABEL, slotSummary } from '../../utils/format';
import { slotsByZDescending } from './layout';
import type { LayerAction } from './layout';

interface LayersPanelProps {
  slots: Slot[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onLayerAction: (id: string, action: LayerAction) => void;
}

export default function LayersPanel({
  slots,
  selectedId,
  onSelect,
  onLayerAction,
}: LayersPanelProps) {
  const ordered = slotsByZDescending(slots);

  return (
    <Card size="small" title="Слои">
      {ordered.length === 0 ? (
        <Typography.Text type="secondary">
          Элементов пока нет — добавьте их слева-палитрой или на канвас.
        </Typography.Text>
      ) : (
        <div className="layers-list">
          {ordered.map((slot, index) => {
            const classes =
              slot.id === selectedId
                ? 'layer-item layer-item-selected'
                : 'layer-item';
            return (
              <div
                key={slot.id ?? index}
                className={classes}
                onClick={() => slot.id && onSelect(slot.id)}
              >
                <span className="layer-item-label" title={slotSummary(slot)}>
                  {SLOT_TYPE_LABEL[slot.type]}
                </span>
                <Space size={2}>
                  <Button
                    size="small"
                    type="text"
                    icon={<ArrowUpOutlined />}
                    disabled={index === 0}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (slot.id) onLayerAction(slot.id, 'forward');
                    }}
                  />
                  <Button
                    size="small"
                    type="text"
                    icon={<ArrowDownOutlined />}
                    disabled={index === ordered.length - 1}
                    onClick={(event) => {
                      event.stopPropagation();
                      if (slot.id) onLayerAction(slot.id, 'backward');
                    }}
                  />
                </Space>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
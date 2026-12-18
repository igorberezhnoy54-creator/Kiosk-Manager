// Панель управления страницами пресета (FEATURE-pages.md, v1.2.0):
// список страниц (имя, таймер автопереключения, порядок), выбор активной
// страницы для канваса. Таймер — секунды автопереключения на страницах;
// 0 — выключен. С последней страницы клиент возвращается к первой.
import { Button, Input, InputNumber, Space, Tooltip, Typography } from 'antd';
import {
  DeleteOutlined,
  DownOutlined,
  PlusOutlined,
  UpOutlined,
} from '@ant-design/icons';
import type { PageDraft } from './usePresetPages';

interface PagesPanelProps {
  pages: PageDraft[];
  activeIndex: number;
  onSelect: (index: number) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onMove: (index: number, dir: -1 | 1) => void;
  onRename: (index: number, name: string) => void;
  onDuration: (index: number, sec: number) => void;
}

export default function PagesPanel({
  pages,
  activeIndex,
  onSelect,
  onAdd,
  onRemove,
  onMove,
  onRename,
  onDuration,
}: PagesPanelProps) {
  return (
    <div>
      <Space style={{ width: '100%', justifyContent: 'space-between' }}>
        <Typography.Text strong>Страницы</Typography.Text>
        <Tooltip title="Добавить страницу">
          <Button size="small" icon={<PlusOutlined />} onClick={onAdd} />
        </Tooltip>
      </Space>
      <Space
        direction="vertical"
        size={6}
        style={{ width: '100%', marginTop: 8 }}
      >
        {pages.map((page, index) => {
          const isActive = index === activeIndex;
          return (
            <div
              key={page.id}
              onClick={() => onSelect(index)}
              style={{
                padding: '6px 8px',
                borderRadius: 8,
                cursor: 'pointer',
                background: isActive ? '#e6f4ff' : 'rgba(0,0,0,0.02)',
                border: isActive
                  ? '1px solid #91caff'
                  : '1px solid rgba(0,0,0,0.06)',
              }}
            >
              <Space size={4} wrap>
                <Tooltip title={`Страница ${index + 1} — имя`}>
                  <Input
                    size="small"
                    value={page.name}
                    style={{ width: 118 }}
                    onChange={(event) => onRename(index, event.target.value)}
                    onClick={(event) => event.stopPropagation()}
                  />
                </Tooltip>
                <Tooltip title="Таймер автопереключения, сек. (0 — выкл)">
                  <InputNumber
                    size="small"
                    min={0}
                    max={86400}
                    value={page.duration_sec}
                    style={{ width: 76 }}
                    addonAfter="с"
                    onChange={(value) =>
                      onDuration(index, Number(value) || 0)
                    }
                    onClick={(event) => event.stopPropagation()}
                  />
                </Tooltip>
              </Space>
              <Space size={2} style={{ marginTop: 4, width: '100%' }}>
                <Tooltip title="Выше">
                  <Button
                    size="small"
                    type="text"
                    icon={<UpOutlined />}
                    disabled={index === 0}
                    onClick={(event) => {
                      event.stopPropagation();
                      onMove(index, -1);
                    }}
                  />
                </Tooltip>
                <Tooltip title="Ниже">
                  <Button
                    size="small"
                    type="text"
                    icon={<DownOutlined />}
                    disabled={index === pages.length - 1}
                    onClick={(event) => {
                      event.stopPropagation();
                      onMove(index, 1);
                    }}
                  />
                </Tooltip>
                <Tooltip
                  title={
                    pages.length <= 1
                      ? 'Пресет всегда содержит хотя бы одну страницу'
                      : 'Удалить страницу'
                  }
                >
                  <Button
                    size="small"
                    type="text"
                    danger
                    icon={<DeleteOutlined />}
                    disabled={pages.length <= 1}
                    onClick={(event) => {
                      event.stopPropagation();
                      onRemove(index);
                    }}
                  />
                </Tooltip>
                <Typography.Text
                  type="secondary"
                  style={{ fontSize: 12, marginLeft: 'auto' }}
                >
                  {page.slots.length} эл.
                </Typography.Text>
              </Space>
            </div>
          );
        })}
      </Space>
      <Typography.Text
        type="secondary"
        style={{ fontSize: 12, display: 'block', marginTop: 8 }}
      >
        Таймер (сек.) — автопереключение страниц; 0 — выключено. С последней
        страницы клиент возвращается к первой. Кнопки на страницах могут
        переключать страницы по клику.
      </Typography.Text>
    </div>
  );
}

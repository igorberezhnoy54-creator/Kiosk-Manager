// Галерея шаблонов экранов (kiosk/docs/FEATURE-interactive-screens.md §2):
// список пресетов с is_template=true (GET /presets, фильтрация на cliente),
// карточка — имя, ориентация и упрощённое мини-превью слотов; кнопка
// «Создать из шаблона» вызывает POST /presets/{id}/use-template и открывает
// редактор созданного рабочего пресета.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  App as AntdApp,
  Alert,
  Button,
  Card,
  Empty,
  Space,
  Spin,
  Tag,
  Typography,
} from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { api } from '../api/client';
import type { Preset, PresetDetail, SlotType } from '../types';
import {
  ORIENTATION_LABEL,
  SLOT_TYPE_LABEL,
  apiErrorMessage,
} from '../utils/format';
import '../styles/panels.css';

// Поле is_template присутствует в PresetOut бэкенда, но types.ts относится
// к общему контракту и не редактируется здесь — объявляем локальное расширение.
interface TemplatePreset extends Preset {
  is_template?: boolean;
}

// Цвета блоков мини-превью по типу слота (упрощённо, без SlotRenderer).
const SLOT_PREVIEW_COLOR: Partial<Record<SlotType, string>> = {
  url: '#e6f4ff',
  image: '#f6ffed',
  video: '#f9f0ff',
  text: '#fffbe6',
  html: '#e6f4ff',
  clock: '#e6fffb',
  ticker: '#fff0f6',
  countdown: '#fff2e8',
  slideshow: '#fcffe6',
  menu: '#f6ffed',
  button: '#fff1f0',
  form: '#efdbff',
};

/** Упрощённое мини-превью пресета: блоки слотов в процентах канваса. */
function TemplatePreview({ preset }: { preset: TemplatePreset }) {
  const detailQuery = useQuery({
    queryKey: ['preset', preset.id],
    queryFn: async () =>
      (await api.get<PresetDetail>(`/presets/${preset.id}`)).data,
  });

  const ratioClass =
    preset.orientation === 'portrait'
      ? 'template-preview-portrait'
      : 'template-preview-landscape';

  if (detailQuery.isLoading) {
    return (
      <div className={`template-preview ${ratioClass} template-preview-center`}>
        <Spin />
      </div>
    );
  }
  if (!detailQuery.data) {
    return (
      <div className={`template-preview ${ratioClass} template-preview-center`}>
        <Typography.Text type="secondary">Превью недоступно</Typography.Text>
      </div>
    );
  }

  // снизу вверх по z_index — порядок наложения как на канвасе.
  const slots = [...(detailQuery.data.slots ?? [])].sort(
    (a, b) => (a.z_index ?? 0) - (b.z_index ?? 0),
  );

  return (
    <div className={`template-preview ${ratioClass}`}>
      {slots.map((slot, index) => (
        <div
          key={slot.id ?? index}
          className="template-preview-slot"
          style={{
            left: `${slot.x ?? 0}%`,
            top: `${slot.y ?? 0}%`,
            width: `${slot.width ?? 100}%`,
            height: `${slot.height ?? 100}%`,
            zIndex: slot.z_index ?? index,
            background: SLOT_PREVIEW_COLOR[slot.type] ?? '#f5f5f5',
          }}
        >
          {SLOT_TYPE_LABEL[slot.type]}
        </div>
      ))}
    </div>
  );
}

export default function Templates() {
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();

  // GET /presets отдаёт все пресеты (включая is_template) — фильтруем здесь.
  const presetsQuery = useQuery({
    queryKey: ['presets'],
    queryFn: async () => (await api.get<TemplatePreset[]>('/presets')).data,
  });

  const templates = (presetsQuery.data ?? []).filter(
    (preset) => preset.is_template === true,
  );

  // «Создать из шаблона»: backend копирует шаблон в рабочий пресет
  // (is_template=false) и возвращает его как GET /presets/{id}.
  const useTemplateMutation = useMutation({
    mutationFn: async (id: string) =>
      (await api.post<PresetDetail>(`/presets/${id}/use-template`)).data,
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ['presets'] });
      message.success('Рабочий пресет создан из шаблона');
      navigate(`/presets/${created.id}`);
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  if (presetsQuery.isLoading) {
    return (
      <div style={{ textAlign: 'center', padding: 48 }}>
        <Spin size="large" />
      </div>
    );
  }
  if (presetsQuery.isError) {
    return <Alert type="error" showIcon message={apiErrorMessage(presetsQuery.error)} />;
  }

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space wrap>
        <Typography.Title level={4} style={{ margin: 0 }}>
          Шаблоны
        </Typography.Title>
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            void presetsQuery.refetch();
          }}
        >
          Обновить
        </Button>
      </Space>
      <Typography.Text type="secondary">
        Готовые экраны для быстрого старта. «Создать из шаблона» делает копию
        как рабочий пресет и открывает её в редакторе.
      </Typography.Text>

      {templates.length === 0 ? (
        <Empty description="Шаблонов пока нет" />
      ) : (
        <div className="template-grid">
          {templates.map((template) => {
            const isCreating =
              useTemplateMutation.isPending &&
              useTemplateMutation.variables === template.id;
            return (
              <Card key={template.id} size="small" title={template.name}>
                <TemplatePreview preset={template} />
                <Space
                  direction="vertical"
                  size="small"
                  style={{ width: '100%', marginTop: 10 }}
                >
                  <Space wrap>
                    <Tag
                      color={
                        template.orientation === 'landscape' ? 'blue' : 'purple'
                      }
                    >
                      {ORIENTATION_LABEL[template.orientation]}
                    </Tag>
                    <Typography.Text type="secondary">
                      {template.grid.cols}×{template.grid.rows}
                    </Typography.Text>
                  </Space>
                  <Button
                    type="primary"
                    icon={<PlusOutlined />}
                    loading={isCreating}
                    onClick={() => useTemplateMutation.mutate(template.id)}
                  >
                    Создать из шаблона
                  </Button>
                </Space>
              </Card>
            );
          })}
        </div>
      )}
    </Space>
  );
}
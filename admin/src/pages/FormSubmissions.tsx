// Страница ответов форм (kiosk/docs/FEATURE-interactive-screens.md §3, Admin):
// по одной таблице на каждую форму, где в заголовках колонок — вопросы
// формы (метки полей из forms-карты бэкенда), строки — ответы.
// GET /api/forms/submissions возвращает {items, forms}; ответы группируются
// по form_id. Удаление — DELETE /api/forms/submissions/{id} (Popconfirm).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Popconfirm,
  Select,
  Space,
  Table,
  Typography,
} from 'antd';
import { DownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../api/client';
import type {
  FormDef,
  FormSubmission,
  FormSubmissionsResponse,
  Preset,
} from '../types';
import { apiErrorMessage, formatDateTime } from '../utils/format';
import '../styles/panels.css';

const SUBMISSION_LIMIT = 500;

function shortId(value: string | null | undefined): string {
  const id = String(value ?? '');
  return id ? `${id.slice(0, 8)}…` : '—';
}

/** Значение ответа → человекочитаемая строка (массивы/объекты — компактно). */
function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (Array.isArray(value)) {
    return value.map((item) => formatValue(item)).join(', ');
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export default function FormSubmissions() {
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const [presetFilter, setPresetFilter] = useState<string>('');
  const [exporting, setExporting] = useState(false);

  const presetsQuery = useQuery({
    queryKey: ['presets'],
    queryFn: async () => (await api.get<Preset[]>('/presets')).data,
  });

  // Фильтр по пресету уходит в API; без фильтра — последние ответы по всем
  // формам. Бэкенд отдаёт {items, forms}: forms — определения форм (title +
  // поля id/label/type) для заголовков-вопросов.
  const submissionsQuery = useQuery({
    queryKey: ['form-submissions', presetFilter],
    queryFn: async () =>
      (
        await api.get<FormSubmissionsResponse>('/forms/submissions', {
          params: presetFilter
            ? { preset_id: presetFilter, limit: SUBMISSION_LIMIT }
            : { limit: SUBMISSION_LIMIT },
        })
      ).data,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/forms/submissions/${id}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['form-submissions'] });
      message.success('Ответ удалён');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  // Удалить ВСЕ ответы формы (кнопка «Удалить все» на карточке формы):
  // DELETE /forms/{form_id}/submissions.
  const deleteFormMutation = useMutation({
    mutationFn: async (formId: string) => {
      await api.delete(`/forms/${formId}/submissions`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['form-submissions'] });
      message.success('Все ответы формы удалены');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  // Экспорт ответов в Excel (.xlsx): GET /forms/submissions/export
  // отдаёт файл (по листу на форму, вопросы — заголовки колонок);
  // скачивание через blob + a.download (имя файла задаём здесь).
  const handleExport = async () => {
    setExporting(true);
    try {
      const response = await api.get<Blob>('/forms/submissions/export', {
        responseType: 'blob',
        params: presetFilter ? { preset_id: presetFilter } : {},
      });
      const blob = new Blob([response.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ответы_форм.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      message.success('Excel скачан');
    } catch (error) {
      message.error(apiErrorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const items = submissionsQuery.data?.items ?? [];
  const forms = submissionsQuery.data?.forms ?? {};

  // Группируем ответы по форме: на каждую форму — своя таблица.
  const byForm = new Map<string, FormSubmission[]>();
  for (const item of items) {
    const group = byForm.get(item.form_id) ?? [];
    group.push(item);
    byForm.set(item.form_id, group);
  }

  // Колонки таблицы формы: Время, Пресет, затем по колонке на вопрос (метка
  // поля); если определение формы не найдено (пресет удалён) — общая колонка
  // «Данные» с сырыми ключами.
  const buildColumns = (
    def: FormDef | undefined,
  ): ColumnsType<FormSubmission> => {
    const columns: ColumnsType<FormSubmission> = [
      {
        title: 'Время',
        dataIndex: 'created_at',
        key: 'created_at',
        width: 170,
        render: (value: string) => formatDateTime(value),
      },
      {
        title: 'Пресет',
        key: 'preset',
        ellipsis: true,
        render: (_: unknown, record: FormSubmission) =>
          record.preset_name ??
          (record.preset_id ? `пресет ${shortId(record.preset_id)}` : '—'),
      },
    ];
    const fields = def?.fields ?? [];
    if (fields.length > 0) {
      for (const field of fields) {
        columns.push({
          title: field.label || field.id || 'Поле',
          key: field.id,
          render: (_: unknown, record: FormSubmission) =>
            formatValue(record.data?.[field.id]),
        });
      }
    } else {
      columns.push({
        title: 'Данные',
        key: 'data',
        ellipsis: true,
        render: (_: unknown, record: FormSubmission) => {
          const entries = Object.entries(record.data ?? {});
          if (entries.length === 0) return '—';
          return entries
            .map(([key, value]) => `${shortId(key)}: ${formatValue(value)}`)
            .join('; ');
        },
      });
    }
    columns.push({
      title: 'Действия',
      key: 'actions',
      width: 110,
      fixed: 'right',
      render: (_: unknown, record: FormSubmission) => (
        <Popconfirm
          title="Удалить ответ?"
          description={`Ответ от ${formatDateTime(record.created_at)} будет удалён безвозвратно.`}
          onConfirm={() => deleteMutation.mutate(record.id)}
          okText="Удалить"
          cancelText="Отмена"
        >
          <Button size="small" danger>
            Удалить
          </Button>
        </Popconfirm>
      ),
    });
    return columns;
  };

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Title level={4} style={{ margin: 0 }}>
        Ответы форм
      </Typography.Title>
      <Space wrap>
        <Select
          style={{ width: 260 }}
          placeholder="Все пресеты"
          allowClear
          loading={presetsQuery.isFetching}
          value={presetFilter || undefined}
          options={(presetsQuery.data ?? []).map((preset) => ({
            value: preset.id,
            label: preset.name,
          }))}
          onChange={(value: string | undefined) =>
            setPresetFilter(typeof value === 'string' ? value : '')
          }
        />
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            void submissionsQuery.refetch();
          }}
        >
          Обновить
        </Button>
        <Button
          icon={<DownloadOutlined />}
          loading={exporting}
          onClick={handleExport}
        >
          Скачать Excel
        </Button>
        <Typography.Text type="secondary">
          Ответы собираются с киосков при отправке формы посетителем.
        </Typography.Text>
      </Space>

      {submissionsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="Не удалось загрузить ответы форм"
          description={apiErrorMessage(submissionsQuery.error)}
          action={
            <Button
              size="small"
              onClick={() => {
                void submissionsQuery.refetch();
              }}
            >
              Повторить
            </Button>
          }
        />
      ) : byForm.size === 0 ? (
        <Card loading={submissionsQuery.isFetching}>
          <Typography.Text type="secondary">Ответов пока нет</Typography.Text>
        </Card>
      ) : (
        [...byForm.entries()].map(([formId, rows]) => {
          const def = forms[formId];
          return (
            <Card
              key={formId}
              title={
                def?.title ? `Форма: ${def.title}` : `Форма ${shortId(formId)}`
              }
              extra={
                <Space size="small">
                  <Typography.Text type="secondary">
                    Ответов: {rows.length}
                  </Typography.Text>
                  <Popconfirm
                    title="Удалить все ответы этой формы?"
                    description="Все ответы будут удалены безвозвратно."
                    onConfirm={() => deleteFormMutation.mutate(formId)}
                    okText="Удалить все"
                    cancelText="Отмена"
                  >
                    <Button
                      size="small"
                      danger
                      loading={deleteFormMutation.isPending}
                    >
                      Удалить все
                    </Button>
                  </Popconfirm>
                </Space>
              }
            >
              <Table<FormSubmission>
                rowKey="id"
                columns={buildColumns(def)}
                dataSource={rows}
                loading={submissionsQuery.isFetching}
                pagination={{
                  pageSize: 10,
                  showTotal: (total: number) => `Всего: ${total}`,
                }}
                locale={{ emptyText: 'Ответов пока нет' }}
                scroll={{ x: 'max-content' }}
              />
            </Card>
          );
        })
      )}
    </Space>
  );
}

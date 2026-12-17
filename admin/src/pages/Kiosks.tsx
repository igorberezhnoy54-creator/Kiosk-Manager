import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App as AntdApp,
  Badge,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tooltip,
  Typography,
} from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  PlusOutlined,
  ReloadOutlined,
  SafetyOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../api/client';
import type { Kiosk, KioskType, Preset } from '../types';
import { apiErrorMessage, formatDateTime } from '../utils/format';

interface KioskFilters {
  search: string;
  type?: KioskType;
  online?: 'true' | 'false';
}

interface KioskFormValues {
  name: string;
  type: KioskType;
  serial?: string;
  preset_id?: string;
}

const TYPE_OPTIONS: { value: KioskType; label: string }[] = [
  { value: 'windows', label: 'Windows' },
  { value: 'android', label: 'Android' },
];

const ONLINE_OPTIONS: { value: 'true' | 'false'; label: string }[] = [
  { value: 'true', label: 'Онлайн' },
  { value: 'false', label: 'Оффлайн' },
];

export default function Kiosks() {
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const [filters, setFilters] = useState<KioskFilters>({ search: '' });
  const [editing, setEditing] = useState<Kiosk | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm<KioskFormValues>();
  const [tokenInfo, setTokenInfo] = useState<{
    kioskName: string;
    token: string;
  } | null>(null);

  const kiosksQuery = useQuery({
    queryKey: ['kiosks', filters],
    queryFn: async () => {
      const { data } = await api.get<Kiosk[]>('/kiosks', {
        params: {
          search: filters.search || undefined,
          type: filters.type,
          online: filters.online,
        },
      });
      return data;
    },
  });

  const presetsQuery = useQuery({
    queryKey: ['presets'],
    queryFn: async () => (await api.get<Preset[]>('/presets')).data,
  });

  useEffect(() => {
    if (modalOpen) {
      form.setFieldsValue(
        editing
          ? {
              name: editing.name,
              type: editing.type,
              serial: editing.serial ?? undefined,
              preset_id: editing.preset_id ?? undefined,
            }
          : { name: undefined, type: undefined, serial: undefined, preset_id: undefined },
      );
    }
  }, [modalOpen, editing, form]);

  const invalidateKiosks = () => {
    void queryClient.invalidateQueries({ queryKey: ['kiosks'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (values: KioskFormValues) => {
      const payload = {
        name: values.name,
        type: values.type,
        serial: values.serial?.trim() ? values.serial.trim() : null,
        preset_id: values.preset_id ?? null,
      };
      if (editing) {
        await api.patch(`/kiosks/${editing.id}`, payload);
      } else {
        await api.post('/kiosks', payload);
      }
    },
    onSuccess: () => {
      invalidateKiosks();
      setModalOpen(false);
      setEditing(null);
      message.success('Киоск сохранён');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/kiosks/${id}`);
    },
    onSuccess: () => {
      invalidateKiosks();
      message.success('Киоск удалён');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const assignMutation = useMutation({
    mutationFn: async ({
      id,
      preset_id,
    }: {
      id: string;
      preset_id: string | null;
    }) => {
      await api.patch(`/kiosks/${id}`, { preset_id });
    },
    onSuccess: () => {
      invalidateKiosks();
      message.success('Пресет назначен');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const rotateMutation = useMutation({
    mutationFn: async (kiosk: Kiosk) => {
      const { data } = await api.post<{ api_token: string }>(
        `/kiosks/${kiosk.id}/rotate-token`,
      );
      return { kioskName: kiosk.name, token: data.api_token };
    },
    onSuccess: (info) => {
      setTokenInfo(info);
      invalidateKiosks();
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const presetName = (presetId: string | null): string => {
    if (!presetId) return '—';
    const preset = presetsQuery.data?.find((p) => p.id === presetId);
    return preset ? preset.name : '—';
  };

  const columns: ColumnsType<Kiosk> = [
    { title: 'Название', dataIndex: 'name', key: 'name' },
    {
      title: 'ID киоска',
      dataIndex: 'id',
      key: 'id',
      render: (id: string) => (
        <Typography.Text
          copyable={{ text: id }}
          style={{ fontSize: 12, color: '#64748b' }}
        >
          {id.slice(0, 8)}…
        </Typography.Text>
      ),
    },
    {
      title: 'Тип',
      dataIndex: 'type',
      key: 'type',
      render: (type: KioskType) => (type === 'windows' ? 'Windows' : 'Android'),
    },
    {
      title: 'Серийный номер',
      dataIndex: 'serial',
      key: 'serial',
      render: (serial: string | null) =>
        serial ? (
          <Typography.Text copyable={{ text: serial }}>{serial}</Typography.Text>
        ) : (
          '—'
        ),
    },
    {
      title: 'Пресет',
      key: 'preset',
      render: (_: unknown, record: Kiosk) => presetName(record.preset_id),
    },
    {
      title: 'Был онлайн',
      dataIndex: 'last_seen_at',
      key: 'last_seen_at',
      render: (value: string | null) => formatDateTime(value),
    },
    {
      title: 'Статус',
      dataIndex: 'is_online',
      key: 'is_online',
      render: (online: boolean) => (
        <Badge
          status={online ? 'success' : 'default'}
          text={online ? 'Онлайн' : 'Оффлайн'}
        />
      ),
    },
    {
      title: 'Действия',
      key: 'actions',
      width: 300,
      render: (_: unknown, record: Kiosk) => (
        // Компактные действия: Select + иконочные кнопки с подсказками,
        // чтобы кнопки не вылезали за пределы ячейки/родительского блока.
        <Space size="small" wrap>
          <Select
            size="small"
            style={{ width: 140 }}
            placeholder="Пресет"
            allowClear
            value={record.preset_id ?? undefined}
            options={(presetsQuery.data ?? []).map((p) => ({
              value: p.id,
              label: p.name,
            }))}
            onChange={(presetId?: string) =>
              assignMutation.mutate({
                id: record.id,
                preset_id: presetId ?? null,
              })
            }
          />
          <Tooltip title="Изменить">
            <Button
              size="small"
              icon={<EditOutlined />}
              onClick={() => {
                setEditing(record);
                setModalOpen(true);
              }}
            />
          </Tooltip>
          <Tooltip title="Показать / обновить токен">
            <Button
              size="small"
              icon={<SafetyOutlined />}
              loading={rotateMutation.isPending}
              onClick={() => rotateMutation.mutate(record)}
            />
          </Tooltip>
          <Popconfirm
            title="Удалить киоск?"
            description={`Киоск «${record.name}» будет удалён.`}
            onConfirm={() => deleteMutation.mutate(record.id)}
            okText="Удалить"
            cancelText="Отмена"
          >
            <Tooltip title="Удалить">
              <Button size="small" danger icon={<DeleteOutlined />} />
            </Tooltip>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Title level={4} style={{ margin: 0 }}>
        Киоски
      </Typography.Title>
      <Typography.Text type="secondary" style={{ fontSize: 13 }}>
        При активации на устройстве введите серийный номер киоска (или его ID).
        Значок копирования рядом — чтобы вставить в клиент.
      </Typography.Text>
      <Space wrap>
        <Input.Search
          allowClear
          // Бэкенд ищет только по названию (Kiosk.name.ilike,
          // backend/app/routers/kiosks.py) — не обещаем поиск по serial.
          placeholder="Поиск по названию"
          style={{ width: 280 }}
          onSearch={(value) => setFilters((f) => ({ ...f, search: value }))}
        />
        <Select
          allowClear
          placeholder="Тип"
          style={{ width: 140 }}
          value={filters.type}
          options={TYPE_OPTIONS}
          onChange={(value?: KioskType) =>
            setFilters((f) => ({ ...f, type: value }))
          }
        />
        <Select
          allowClear
          placeholder="Статус"
          style={{ width: 140 }}
          value={filters.online}
          options={ONLINE_OPTIONS}
          onChange={(value?: 'true' | 'false') =>
            setFilters((f) => ({ ...f, online: value }))
          }
        />
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            invalidateKiosks();
            void presetsQuery.refetch();
          }}
        >
          Обновить
        </Button>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
        >
          Создать киоск
        </Button>
      </Space>
      <Table<Kiosk>
        rowKey="id"
        columns={columns}
        dataSource={kiosksQuery.data ?? []}
        loading={kiosksQuery.isFetching}
        pagination={{ pageSize: 10, showTotal: (total: number) => `Всего: ${total}` }}
      />

      <Modal
        title={editing ? 'Изменить киоск' : 'Новый киоск'}
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onOk={() => form.submit()}
        confirmLoading={saveMutation.isPending}
        destroyOnClose
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => saveMutation.mutate(values)}
        >
          <Form.Item
            name="name"
            label="Название"
            rules={[{ required: true, message: 'Укажите название' }]}
          >
            <Input placeholder="Например: Коридор 1 этаж" />
          </Form.Item>
          <Form.Item
            name="type"
            label="Тип"
            rules={[{ required: true, message: 'Выберите тип' }]}
          >
            <Select options={TYPE_OPTIONS} placeholder="Тип устройства" />
          </Form.Item>
          <Form.Item name="serial" label="Серийный номер">
            <Input placeholder="Необязательно" />
          </Form.Item>
          <Form.Item name="preset_id" label="Пресет">
            <Select
              allowClear
              placeholder="Не назначен"
              options={(presetsQuery.data ?? []).map((p) => ({
                value: p.id,
                label: p.name,
              }))}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Новый токен киоска"
        open={tokenInfo !== null}
        onCancel={() => setTokenInfo(null)}
        footer={
          <Button onClick={() => setTokenInfo(null)}>Закрыть</Button>
        }
      >
        <Typography.Paragraph type="warning">
          Токен показан только сейчас и больше не будет отображаться.
          Сохраните его — он нужен для активации клиента.
        </Typography.Paragraph>
        {tokenInfo && (
          <>
            <Typography.Text strong>{tokenInfo.kioskName}</Typography.Text>
            <Typography.Paragraph copyable={{ text: tokenInfo.token }}>
              <Typography.Text code>{tokenInfo.token}</Typography.Text>
            </Typography.Paragraph>
          </>
        )}
      </Modal>
    </Space>
  );
}
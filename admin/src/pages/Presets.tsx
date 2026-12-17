import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  App as AntdApp,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { CopyOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../api/client';
import type { Orientation, Preset } from '../types';
import {
  GRID_OPTIONS,
  ORIENTATION_LABEL,
  apiErrorMessage,
  keyToGrid,
} from '../utils/format';

interface PresetFormValues {
  name: string;
  description?: string;
  orientation: Orientation;
  grid: string;
}

export default function Presets() {
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm<PresetFormValues>();

  const presetsQuery = useQuery({
    queryKey: ['presets'],
    queryFn: async () => (await api.get<Preset[]>('/presets')).data,
  });

  const createMutation = useMutation({
    mutationFn: async (values: PresetFormValues) => {
      await api.post('/presets', {
        name: values.name,
        description: values.description?.trim()
          ? values.description.trim()
          : null,
        orientation: values.orientation,
        grid: keyToGrid(values.grid),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['presets'] });
      setModalOpen(false);
      message.success('Пресет создан');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.post(`/presets/${id}/duplicate`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['presets'] });
      message.success('Пресет дублирован');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/presets/${id}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['presets'] });
      message.success('Пресет удалён');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const columns: ColumnsType<Preset> = [
    { title: 'Название', dataIndex: 'name', key: 'name' },
    {
      title: 'Описание',
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
      render: (description: string | null) => description ?? '—',
    },
    {
      title: 'Ориентация',
      dataIndex: 'orientation',
      key: 'orientation',
      render: (orientation: Orientation) => (
        <Tag color={orientation === 'landscape' ? 'blue' : 'purple'}>
          {ORIENTATION_LABEL[orientation]}
        </Tag>
      ),
    },
    {
      title: 'Сетка',
      key: 'grid',
      render: (_: unknown, record: Preset) =>
        `${record.grid.cols}×${record.grid.rows}`,
    },
    {
      title: 'Действия',
      key: 'actions',
      width: 190,
      render: (_: unknown, record: Preset) => (
        // Компактные действия: второстепенные — иконки с подсказками,
        // чтобы кнопки не вылезали за пределы ячейки/родительского блока.
        <Space size="small" wrap>
          <Button
            size="small"
            type="primary"
            ghost
            onClick={() => navigate(`/presets/${record.id}`)}
          >
            Редактор
          </Button>
          <Tooltip title="Дублировать">
            <Button
              size="small"
              icon={<CopyOutlined />}
              loading={duplicateMutation.isPending}
              onClick={() => duplicateMutation.mutate(record.id)}
            />
          </Tooltip>
          <Popconfirm
            title="Удалить пресет?"
            description={`Пресет «${record.name}» будет удалён вместе со слотами.`}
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
      <Space wrap>
        <Typography.Title level={4} style={{ margin: 0 }}>
          Пресеты
        </Typography.Title>
        <Button
          type="primary"
          icon={<PlusOutlined />}
          onClick={() => setModalOpen(true)}
        >
          Создать пресет
        </Button>
      </Space>
      <Table<Preset>
        rowKey="id"
        columns={columns}
        dataSource={presetsQuery.data ?? []}
        loading={presetsQuery.isFetching}
        pagination={{ pageSize: 10 }}
      />

      <Modal
        title="Новый пресет"
        open={modalOpen}
        onCancel={() => setModalOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={createMutation.isPending}
        destroyOnClose
      >
        <Form
          form={form}
          layout="vertical"
          initialValues={{ orientation: 'landscape', grid: '2x1' }}
          onFinish={(values) => createMutation.mutate(values)}
        >
          <Form.Item
            name="name"
            label="Название"
            rules={[{ required: true, message: 'Укажите название' }]}
          >
            <Input placeholder="Например: Входная группа" />
          </Form.Item>
          <Form.Item name="description" label="Описание">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item
            name="orientation"
            label="Ориентация"
            rules={[{ required: true, message: 'Выберите ориентацию' }]}
          >
            <Select
              options={[
                { value: 'landscape', label: 'Ландшафт (16:9)' },
                { value: 'portrait', label: 'Портрет (9:16)' },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="grid"
            label="Сетка"
            rules={[{ required: true, message: 'Выберите сетку' }]}
          >
            <Select
              options={GRID_OPTIONS.map((o) => ({
                value: o.value,
                label: o.label,
              }))}
            />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
// CRUD-страница блюд меню столовой (см. docs/FEATURE-widgets-menu.md §3).
// API: GET/POST/PATCH/DELETE /api/menu-items, GET /api/menu-items/categories.
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App as AntdApp,
  AutoComplete,
  Badge,
  Button,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Switch,
  Table,
  Typography,
} from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../api/client';
import type { MenuItem, MenuItemPayload } from '../types';
import { apiErrorMessage } from '../utils/format';
import MenuImagePicker from '../components/MenuImagePicker';

interface MenuFilters {
  category?: string;
  search: string;
}

interface MenuFormValues {
  category: string;
  name: string;
  description?: string;
  price: number;
  is_available: boolean;
  show_price: boolean;
  position: number;
  image_media_id?: string | null;
}

function formatPrice(price: number): string {
  return `${price.toLocaleString('ru-RU', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ₽`;
}

export default function MenusPage() {
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const [filters, setFilters] = useState<MenuFilters>({ search: '' });
  const [editing, setEditing] = useState<MenuItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm<MenuFormValues>();

  const itemsQuery = useQuery({
    queryKey: ['menu-items', filters.category ?? ''],
    queryFn: async () => {
      const { data } = await api.get<MenuItem[]>('/menu-items', {
        params: { category: filters.category || undefined },
      });
      return data;
    },
  });

  const categoriesQuery = useQuery({
    queryKey: ['menu-categories'],
    queryFn: async () =>
      (await api.get<string[]>('/menu-items/categories')).data,
  });

  const visibleItems = useMemo(() => {
    const query = filters.search.trim().toLowerCase();
    const items = itemsQuery.data ?? [];
    if (!query) return items;
    return items.filter((item) =>
      item.name.toLowerCase().includes(query),
    );
  }, [itemsQuery.data, filters.search]);

  // Синхронизация полей формы при открытии модалки (как в Kiosks.tsx):
  // иначе store формы сохраняет значения предыдущего редактирования.
  useEffect(() => {
    if (!modalOpen) return;
    form.setFieldsValue(
      editing
        ? {
            category: editing.category,
            name: editing.name,
            description: editing.description ?? undefined,
            price: editing.price,
            is_available: editing.is_available,
            show_price: editing.show_price,
            position: editing.position,
            image_media_id: editing.image_media_id ?? undefined,
          }
        : {
            category: undefined,
            name: undefined,
            description: undefined,
            price: 0,
            is_available: true,
            show_price: true,
            position: 0,
            image_media_id: undefined,
          },
    );
  }, [modalOpen, editing, form]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['menu-items'] });
    void queryClient.invalidateQueries({ queryKey: ['menu-categories'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (values: MenuFormValues) => {
      const payload: MenuItemPayload = {
        category: values.category.trim(),
        name: values.name.trim(),
        description: values.description?.trim() ? values.description.trim() : null,
        price: values.price ?? 0,
        is_available: values.is_available ?? true,
        show_price: values.show_price ?? true,
        position: values.position ?? 0,
        image_media_id: values.image_media_id ?? null,
      };
      if (editing) {
        await api.patch(`/menu-items/${editing.id}`, payload);
      } else {
        await api.post('/menu-items', payload);
      }
    },
    onSuccess: () => {
      invalidate();
      setModalOpen(false);
      setEditing(null);
      message.success('Блюдо сохранено');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/menu-items/${id}`);
    },
    onSuccess: () => {
      invalidate();
      message.success('Блюдо удалено');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  // По-позиционное скрытие цены: быстрый переключатель прямо в таблице.
  const toggleShowPrice = useMutation({
    mutationFn: async ({
      id,
      show_price,
    }: {
      id: string;
      show_price: boolean;
    }) => {
      await api.patch(`/menu-items/${id}`, { show_price });
    },
    onSuccess: () => {
      invalidate();
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const openModal = (item: MenuItem | null) => {
    setEditing(item);
    setModalOpen(true);
  };

  const columns: ColumnsType<MenuItem> = [
    {
      title: 'Фото',
      key: 'thumb',
      width: 80,
      render: (_: unknown, record: MenuItem) =>
        record.image_url ? (
          <img
            src={record.image_url}
            alt=""
            className="media-table-thumb"
          />
        ) : (
          '—'
        ),
    },
    { title: 'Категория', dataIndex: 'category', key: 'category' },
    { title: 'Название', dataIndex: 'name', key: 'name' },
    {
      title: 'Описание',
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
      render: (description: string | null) => description ?? '—',
    },
    {
      title: 'Цена',
      key: 'price',
      render: (_: unknown, record: MenuItem) => (
        <Space size="small">
          <span style={record.show_price ? undefined : { opacity: 0.45 }}>
            {formatPrice(record.price)}
          </span>
          <Switch
            size="small"
            checked={record.show_price}
            loading={toggleShowPrice.isPending}
            onChange={(checked) =>
              toggleShowPrice.mutate({ id: record.id, show_price: checked })
            }
          />
        </Space>
      ),
    },
    {
      title: 'Наличие',
      dataIndex: 'is_available',
      key: 'is_available',
      render: (isAvailable: boolean) => (
        <Badge
          status={isAvailable ? 'success' : 'default'}
          text={isAvailable ? 'В наличии' : 'Нет'}
        />
      ),
    },
    { title: 'Позиция', dataIndex: 'position', key: 'position', width: 90 },
    {
      title: 'Действия',
      key: 'actions',
      width: 200,
      render: (_: unknown, record: MenuItem) => (
        <Space size="small">
          <Button size="small" onClick={() => openModal(record)}>
            Изменить
          </Button>
          <Popconfirm
            title="Удалить блюдо?"
            description={`«${record.name}» будет удалено из меню.`}
            onConfirm={() => deleteMutation.mutate(record.id)}
            okText="Удалить"
            cancelText="Отмена"
          >
            <Button size="small" danger>
              Удалить
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const categoryOptions = (categoriesQuery.data ?? []).map((c) => ({
    value: c,
  }));

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Title level={4} style={{ margin: 0 }}>
        Меню столовой
      </Typography.Title>
      <Space wrap>
        <Input.Search
          allowClear
          placeholder="Поиск по названию"
          style={{ width: 260 }}
          onSearch={(value) => setFilters((f) => ({ ...f, search: value }))}
          onChange={(e) => {
            if (!e.target.value) {
              setFilters((f) => ({ ...f, search: '' }));
            }
          }}
        />
        <Select
          allowClear
          placeholder="Категория"
          style={{ width: 200 }}
          loading={categoriesQuery.isFetching}
          value={filters.category}
          options={categoryOptions}
          onChange={(value?: string) =>
            setFilters((f) => ({ ...f, category: value }))
          }
        />
        <Button type="primary" icon={<PlusOutlined />} onClick={() => openModal(null)}>
          Добавить блюдо
        </Button>
      </Space>
      <Table<MenuItem>
        rowKey="id"
        columns={columns}
        dataSource={visibleItems}
        loading={itemsQuery.isFetching}
        pagination={{ pageSize: 10, showTotal: (total: number) => `Всего: ${total}` }}
      />

      <Modal
        title={editing ? 'Изменить блюдо' : 'Новое блюдо'}
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onOk={() => form.submit()}
        confirmLoading={saveMutation.isPending}
        destroyOnClose
      >
        <Form<MenuFormValues>
          form={form}
          layout="vertical"
          initialValues={{
            is_available: true,
            show_price: true,
            position: 0,
            price: 0,
          }}
          onFinish={(values) => saveMutation.mutate(values)}
        >
          <Form.Item
            name="category"
            label="Категория"
            rules={[{ required: true, message: 'Укажите категорию' }]}
          >
            <AutoComplete
              options={categoryOptions}
              placeholder="Например: Первое, Супы, Напитки"
              filterOption={(input, option) =>
                String(option?.value ?? '')
                  .toLowerCase()
                  .includes(input.toLowerCase())
              }
            />
          </Form.Item>
          <Form.Item
            name="name"
            label="Название"
            rules={[{ required: true, message: 'Укажите название' }]}
          >
            <Input placeholder="Например: Борщ с говядиной" />
          </Form.Item>
          <Form.Item name="description" label="Описание">
            <Input.TextArea rows={3} placeholder="Необязательно" />
          </Form.Item>
          <Form.Item
            name="price"
            label="Цена, ₽"
            rules={[{ required: true, message: 'Укажите цену' }]}
          >
            <InputNumber
              style={{ width: '100%' }}
              min={0}
              step={0.01}
              precision={2}
              placeholder="0.00"
            />
          </Form.Item>
          <Form.Item
            name="is_available"
            label="В наличии"
            valuePropName="checked"
          >
            <Switch />
          </Form.Item>
          <Form.Item
            name="show_price"
            label="Показывать цену"
            valuePropName="checked"
          >
            <Switch />
          </Form.Item>
          <Form.Item name="position" label="Позиция сортировки">
            <InputNumber style={{ width: '100%' }} min={0} step={1} />
          </Form.Item>
          <Form.Item name="image_media_id" label="Фото блюда">
            <MenuImagePicker />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
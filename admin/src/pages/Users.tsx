// CRUD-страница пользователей (kiosk/docs/FEATURE-users-dashboard.md §1).
// API: GET/POST/PATCH/DELETE /api/users — доступно только роли admin
// (страница обёрнута в AdminOnly в App.tsx; viewer/display туда не попадут).
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  Typography,
} from 'antd';
import { PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import type { User, UserCreate, UserRole, UserUpdate } from '../types';
import {
  apiErrorMessage,
  formatDateTime,
  USER_ROLE_LABEL,
  USER_ROLE_TAG_COLOR,
} from '../utils/format';

const ROLE_ORDER: UserRole[] = ['admin', 'viewer', 'display'];

const ROLE_OPTIONS: { value: UserRole; label: string }[] = ROLE_ORDER.map(
  (role) => ({ value: role, label: USER_ROLE_LABEL[role] }),
);

interface UserFormValues {
  username?: string;
  password?: string;
  role: UserRole;
}

export default function UsersPage() {
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();
  const { user: currentUser } = useAuth();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<User | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form] = Form.useForm<UserFormValues>();

  const usersQuery = useQuery({
    queryKey: ['users'],
    queryFn: async () => (await api.get<User[]>('/users')).data,
  });

  const users = usersQuery.data ?? [];
  const adminCount = users.filter((u) => u.role === 'admin').length;

  const visibleUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return users;
    return users.filter((u) => u.username.toLowerCase().includes(query));
  }, [users, search]);

  // Синхронизация полей формы при открытии модалки (как в Kiosks.tsx):
  // иначе store формы сохраняет значения предыдущего редактирования.
  useEffect(() => {
    if (!modalOpen) return;
    form.setFieldsValue(
      editing
        ? { username: editing.username, password: undefined, role: editing.role }
        : { username: undefined, password: undefined, role: 'viewer' },
    );
  }, [modalOpen, editing, form]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (values: UserFormValues) => {
      if (editing) {
        // PATCH: хотя бы одно поле. Роль отправляем всегда, пароль —
        // только если заполнен (иначе бэкенд вернул бы 422 на null).
        const payload: UserUpdate = { role: values.role };
        if (values.password) {
          payload.password = values.password;
        }
        await api.patch(`/users/${editing.id}`, payload);
      } else {
        const payload: UserCreate = {
          username: (values.username ?? '').trim(),
          password: values.password ?? '',
          role: values.role,
        };
        await api.post('/users', payload);
      }
    },
    onSuccess: () => {
      invalidate();
      setModalOpen(false);
      setEditing(null);
      message.success(editing ? 'Пользователь сохранён' : 'Пользователь создан');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/users/${id}`);
    },
    onSuccess: () => {
      invalidate();
      message.success('Пользователь удалён');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const isSelf = (record: User): boolean => record.id === currentUser?.id;

  // Удаление скрыто для себя и для единственного admin: бэкенд отклонит
  // оба случая (400/409), но кнопку лучше не показывать.
  const canDelete = (record: User): boolean => {
    if (isSelf(record)) return false;
    if (record.role === 'admin' && adminCount <= 1) return false;
    return true;
  };

  const columns: ColumnsType<User> = [
    {
      title: 'Имя пользователя',
      dataIndex: 'username',
      key: 'username',
      render: (username: string, record: User) => (
        <Space size="small">
          <span>{username}</span>
          {isSelf(record) && <Tag>вы</Tag>}
        </Space>
      ),
    },
    {
      title: 'Роль',
      dataIndex: 'role',
      key: 'role',
      render: (role: UserRole) => (
        <Tag color={USER_ROLE_TAG_COLOR[role]}>
          {USER_ROLE_LABEL[role] ?? role}
        </Tag>
      ),
    },
    {
      title: 'Создан',
      dataIndex: 'created_at',
      key: 'created_at',
      render: (value: string) => formatDateTime(value),
    },
    {
      title: 'Действия',
      key: 'actions',
      width: 220,
      render: (_: unknown, record: User) => (
        <Space size="small">
          <Button
            size="small"
            onClick={() => {
              setEditing(record);
              setModalOpen(true);
            }}
          >
            Изменить
          </Button>
          {canDelete(record) && (
            <Popconfirm
              title="Удалить пользователя?"
              description={`Пользователь «${record.username}» будет удалён.`}
              onConfirm={() => deleteMutation.mutate(record.id)}
              okText="Удалить"
              cancelText="Отмена"
            >
              <Button size="small" danger>
                Удалить
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Title level={4} style={{ margin: 0 }}>
        Пользователи
      </Typography.Title>
      <Space wrap>
        <Input.Search
          allowClear
          placeholder="Поиск по имени"
          style={{ width: 260 }}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            void usersQuery.refetch();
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
          Создать пользователя
        </Button>
      </Space>
      <Table<User>
        rowKey="id"
        columns={columns}
        dataSource={visibleUsers}
        loading={usersQuery.isFetching}
        pagination={{ pageSize: 10, showTotal: (total: number) => `Всего: ${total}` }}
      />

      <Modal
        title={
          editing
            ? `Изменить пользователя «${editing.username}»`
            : 'Новый пользователь'
        }
        open={modalOpen}
        onCancel={() => {
          setModalOpen(false);
          setEditing(null);
        }}
        onOk={() => form.submit()}
        confirmLoading={saveMutation.isPending}
        destroyOnClose
      >
        <Form<UserFormValues>
          form={form}
          layout="vertical"
          onFinish={(values) => saveMutation.mutate(values)}
        >
          {editing ? (
            // Имя нельзя менять (PATCH принимает только role/password).
            <Form.Item label="Имя пользователя">
              <Input value={editing.username} disabled />
            </Form.Item>
          ) : (
            <Form.Item
              name="username"
              label="Имя пользователя"
              rules={[{ required: true, message: 'Укажите имя пользователя' }]}
            >
              <Input placeholder="Например: operator1" autoComplete="off" />
            </Form.Item>
          )}
          <Form.Item
            name="password"
            label={editing ? 'Новый пароль' : 'Пароль'}
            extra={
              editing
                ? 'Оставьте пустым, чтобы не менять пароль'
                : 'Минимум 6 символов'
            }
            rules={[
              {
                validator: (_, value: string | undefined) => {
                  if (!editing && !value) {
                    return Promise.reject(new Error('Укажите пароль'));
                  }
                  if (value && value.length < 6) {
                    return Promise.reject(
                      new Error('Пароль должен быть не короче 6 символов'),
                    );
                  }
                  return Promise.resolve();
                },
              },
            ]}
          >
            <Input.Password
              placeholder="Минимум 6 символов"
              autoComplete="new-password"
            />
          </Form.Item>
          <Form.Item
            name="role"
            label="Роль"
            rules={[{ required: true, message: 'Выберите роль' }]}
          >
            <Select options={ROLE_OPTIONS} placeholder="Роль пользователя" />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}

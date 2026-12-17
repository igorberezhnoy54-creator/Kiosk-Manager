import { useMutation } from '@tanstack/react-query';
import {
  App as AntdApp,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  Space,
  Tag,
  Typography,
} from 'antd';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { apiErrorMessage } from '../utils/format';

interface PasswordFormValues {
  current_password: string;
  new_password: string;
  confirm_password: string;
}

export default function SettingsPage() {
  const { user } = useAuth();
  const { message } = AntdApp.useApp();
  const [form] = Form.useForm<PasswordFormValues>();

  const changePassword = useMutation({
    mutationFn: async (values: PasswordFormValues) => {
      await api.post('/auth/password', {
        current_password: values.current_password,
        new_password: values.new_password,
      });
    },
    onSuccess: () => {
      message.success('Пароль изменён');
      form.resetFields();
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Title level={4} style={{ margin: 0 }}>
        Настройки
      </Typography.Title>
      <Card title="Текущий пользователь">
        {user ? (
          <Descriptions column={1} bordered size="small">
            <Descriptions.Item label="Имя пользователя">
              {user.username}
            </Descriptions.Item>
            <Descriptions.Item label="Роль">
              {user.role === 'admin' ? (
                <Tag color="blue">Администратор</Tag>
              ) : (
                <Tag>{user.role}</Tag>
              )}
            </Descriptions.Item>
            <Descriptions.Item label="ID">
              <Typography.Text code>{user.id}</Typography.Text>
            </Descriptions.Item>
          </Descriptions>
        ) : (
          <Typography.Text type="secondary">
            Пользователь не определён
          </Typography.Text>
        )}
      </Card>
      <Card title="Смена пароля" style={{ maxWidth: 480 }}>
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => changePassword.mutate(values)}
        >
          <Form.Item
            name="current_password"
            label="Текущий пароль"
            rules={[{ required: true, message: 'Введите текущий пароль' }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Form.Item
            name="new_password"
            label="Новый пароль"
            rules={[
              { required: true, message: 'Введите новый пароль' },
              { min: 6, message: 'Минимум 6 символов' },
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Form.Item
            name="confirm_password"
            label="Повторите новый пароль"
            dependencies={['new_password']}
            rules={[
              { required: true, message: 'Повторите новый пароль' },
              ({ getFieldValue }) => ({
                validator(_, value: string) {
                  if (!value || getFieldValue('new_password') === value) {
                    return Promise.resolve();
                  }
                  return Promise.reject(new Error('Пароли не совпадают'));
                },
              }),
            ]}
          >
            <Input.Password autoComplete="new-password" />
          </Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            loading={changePassword.isPending}
          >
            Изменить пароль
          </Button>
        </Form>
      </Card>
    </Space>
  );
}
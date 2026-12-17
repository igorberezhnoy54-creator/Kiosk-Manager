import { App as AntdApp, Alert, Button, Card, Form, Input, Typography } from 'antd';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { Navigate, useNavigate } from 'react-router-dom';
import { getAccessToken } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import { homePathFor } from '../utils/roles';
import { apiErrorMessage } from '../utils/format';

interface LoginFormValues {
  username: string;
  password: string;
}

export default function Login() {
  const { login, isAuthenticated, user } = useAuth();
  const { message } = AntdApp.useApp();
  const navigate = useNavigate();
  const [form] = Form.useForm<LoginFormValues>();

  // Редиректим домой только если есть и пользователь, и access-токен.
  // Иначе (устаревшее состояние пользователя без токенов) показываем
  // форму — это размыкает цикл редиректов после forceLogout.
  if (isAuthenticated && getAccessToken()) {
    return <Navigate to={homePathFor(user?.role)} replace />;
  }

  const finish = async (values: LoginFormValues) => {
    try {
      const loggedIn = await login(values.username, values.password);
      message.success('Вход выполнен');
      navigate(homePathFor(loggedIn.role), { replace: true });
    } catch (error) {
      message.error(apiErrorMessage(error));
    }
  };

  return (
    <div className="login-page">
      <Card className="login-card">
        <Typography.Title level={3} style={{ textAlign: 'center', marginBottom: 8 }}>
          Kiosk Manager
        </Typography.Title>
        <Typography.Paragraph
          type="secondary"
          style={{ textAlign: 'center' }}
        >
          Вход в панель администратора
        </Typography.Paragraph>
        <Alert
          type="info"
          showIcon
          message="Демо-доступ: пользователь school"
          style={{ marginBottom: 16 }}
        />
        <Form
          form={form}
          layout="vertical"
          onFinish={(values) => {
            void finish(values);
          }}
        >
          <Form.Item
            name="username"
            rules={[{ required: true, message: 'Введите имя пользователя' }]}
          >
            <Input
              prefix={<UserOutlined />}
              placeholder="Имя пользователя"
              autoComplete="username"
            />
          </Form.Item>
          <Form.Item
            name="password"
            rules={[{ required: true, message: 'Введите пароль' }]}
          >
            <Input.Password
              prefix={<LockOutlined />}
              placeholder="Пароль"
              autoComplete="current-password"
              onPressEnter={() => form.submit()}
            />
          </Form.Item>
          <Button type="primary" htmlType="submit" block>
            Войти
          </Button>
        </Form>
      </Card>
    </div>
  );
}
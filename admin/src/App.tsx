import type { ReactNode } from 'react';
import {
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { Button, Layout, Menu, Space, Tag, Typography } from 'antd';
import {
  AppstoreOutlined,
  BlockOutlined,
  CloudDownloadOutlined,
  DatabaseOutlined,
  DesktopOutlined,
  FileTextOutlined,
  PictureOutlined,
  ProfileOutlined,
  SettingOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import { DashboardOutlined, TeamOutlined } from '@ant-design/icons';
import { useAuth } from './auth/AuthContext';
import { DISPLAY_ROLE, homePathFor } from './utils/roles';
import Login from './pages/Login';
import Display from './pages/Display';
import Dashboard from './pages/Dashboard';
import Kiosks from './pages/Kiosks';
import Presets from './pages/Presets';
import PresetEditor from './pages/PresetEditor';
import MediaPage from './pages/Media';
import MenusPage from './pages/Menus';
import SettingsPage from './pages/Settings';
import LogsPage from './pages/Logs';
import UsersPage from './pages/Users';
import Templates from './pages/Templates';
import FormSubmissions from './pages/FormSubmissions';
import Clients from './pages/Clients';

const { Header, Sider, Content } = Layout;

/** Guard для админ-панели: admin/viewer; display → /display; гость → /login. */
function Protected() {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (user?.role === DISPLAY_ROLE) {
    return <Navigate to="/display" replace />;
  }

  const selectedKey = location.pathname.startsWith('/presets')
    ? '/presets'
    : location.pathname;

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider theme="dark" width={220}>
        <div className="app-logo">Kiosk Manager</div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[selectedKey]}
          onClick={({ key }) => navigate(key)}
          items={[
            { key: '/dashboard', icon: <DashboardOutlined />, label: 'Обзор' },
            { key: '/kiosks', icon: <DesktopOutlined />, label: 'Киоски' },
            { key: '/presets', icon: <AppstoreOutlined />, label: 'Пресеты' },
            { key: '/media', icon: <PictureOutlined />, label: 'Медиа' },
            { key: '/menu-items', icon: <DatabaseOutlined />, label: 'Меню столовой' },
            { key: '/display', icon: <VideoCameraOutlined />, label: 'Веб-киоск' },
            { key: '/logs', icon: <FileTextOutlined />, label: 'Журнал' },
            { key: '/settings', icon: <SettingOutlined />, label: 'Настройки' },
            // Пользователи — только для admin (FEATURE-users-dashboard §1).
            ...(user?.role === 'admin'
              ? [
                  {
                    key: '/users',
                    icon: <TeamOutlined />,
                    label: 'Пользователи',
                  },
                  // Интерактивные экраны (FEATURE-interactive-screens.md):
                  // галерея шаблонов и ответы форм — только для admin.
                  {
                    key: '/templates',
                    icon: <BlockOutlined />,
                    label: 'Шаблоны',
                  },
                  {
                    key: '/form-submissions',
                    icon: <ProfileOutlined />,
                    label: 'Ответы форм',
                  },
                  {
                    key: '/clients',
                    icon: <CloudDownloadOutlined />,
                    label: 'Клиенты',
                  },
                ]
              : []),
          ]}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            background: '#fff',
            paddingInline: 24,
          }}
        >
          <Space>
            <Typography.Text>{user?.username}</Typography.Text>
            <Tag color={user?.role === 'admin' ? 'blue' : 'default'}>
              {user?.role === 'admin' ? 'администратор' : user?.role ?? ''}
            </Tag>
            <Button onClick={handleLogout}>Выйти</Button>
          </Space>
        </Header>
        <Content style={{ padding: 24 }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}

/** Guard веб-вьюера: display/admin; viewer → /dashboard; гость → /login. */
function DisplayGuard({ children }: { children: ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (user?.role === 'viewer') {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

/** Guard страницы users: только admin; viewer → /dashboard; гость → /login.
 * Используется внутри <Protected />, поэтому редирект на display там
 * уже исключён, но проверки оставлены для самодостаточности. */
function AdminOnly({ children }: { children: ReactNode }) {
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (user?.role !== 'admin') {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

/** Корневой редирект по роли. */
function RootRedirect() {
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={homePathFor(user?.role)} replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/display"
        element={
          <DisplayGuard>
            <Display />
          </DisplayGuard>
        }
      />
      <Route element={<Protected />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/kiosks" element={<Kiosks />} />
        <Route path="/presets" element={<Presets />} />
        <Route path="/presets/:id" element={<PresetEditor />} />
        <Route path="/media" element={<MediaPage />} />
        <Route path="/menu-items" element={<MenusPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/logs" element={<LogsPage />} />
        <Route
          path="/templates"
          element={
            <AdminOnly>
              <Templates />
            </AdminOnly>
          }
        />
        <Route
          path="/form-submissions"
          element={
            <AdminOnly>
              <FormSubmissions />
            </AdminOnly>
          }
        />
        <Route
          path="/clients"
          element={
            <AdminOnly>
              <Clients />
            </AdminOnly>
          }
        />
        <Route
          path="/users"
          element={
            <AdminOnly>
              <UsersPage />
            </AdminOnly>
          }
        />
      </Route>
      <Route path="/" element={<RootRedirect />} />
      <Route path="*" element={<RootRedirect />} />
    </Routes>
  );
}

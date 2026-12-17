// Дашборд «Обзор» (kiosk/docs/FEATURE-users-dashboard.md §2): GET /stats.
// Лендинг для admin/viewer после входа (App.tsx: homePathFor → /dashboard).
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  Button,
  Card,
  Col,
  Row,
  Skeleton,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from 'antd';
import {
  AlertOutlined,
  AppstoreOutlined,
  BlockOutlined,
  DesktopOutlined,
  DatabaseOutlined,
  FileTextOutlined,
  PictureOutlined,
  ProfileOutlined,
  ReloadOutlined,
  SettingOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { Link } from 'react-router-dom';
import type { ColumnsType } from 'antd/es/table';
import { api } from '../api/client';
import type { RecentEvent, Stats } from '../types';
import { apiErrorMessage, formatDateTime } from '../utils/format';

const EVENT_COLUMNS: ColumnsType<RecentEvent> = [
  {
    title: 'Время',
    dataIndex: 'created_at',
    key: 'created_at',
    render: (value: string) => formatDateTime(value),
  },
  {
    title: 'Киоск',
    key: 'kiosk',
    render: (_: unknown, record: RecentEvent) => record.kiosk_name ?? '—',
  },
  {
    title: 'Событие',
    dataIndex: 'event_type',
    key: 'event_type',
    render: (type: string) => (
      <Tag color={type === 'error' ? 'red' : 'blue'}>{type}</Tag>
    ),
  },
];

interface StatCardProps {
  title: string;
  value: number;
  icon?: ReactNode;
  suffix?: ReactNode;
  danger?: boolean;
}

function StatCard({ title, value, icon, suffix, danger }: StatCardProps) {
  return (
    <Card>
      <Statistic
        title={title}
        value={value}
        prefix={icon}
        suffix={suffix}
        valueStyle={danger ? { color: '#cf1322' } : undefined}
      />
    </Card>
  );
}

const QUICK_LINKS: { path: string; label: string; icon: ReactNode }[] = [
  { path: '/kiosks', label: 'Киоски', icon: <DesktopOutlined /> },
  { path: '/presets', label: 'Пресеты', icon: <AppstoreOutlined /> },
  { path: '/templates', label: 'Шаблоны', icon: <BlockOutlined /> },
  {
    path: '/form-submissions',
    label: 'Ответы форм',
    icon: <ProfileOutlined />,
  },
  { path: '/menu-items', label: 'Меню', icon: <DatabaseOutlined /> },
  { path: '/media', label: 'Медиа', icon: <PictureOutlined /> },
  { path: '/settings', label: 'Настройки', icon: <SettingOutlined /> },
];

export default function Dashboard() {
  const statsQuery = useQuery({
    queryKey: ['stats'],
    queryFn: async () => (await api.get<Stats>('/stats')).data,
  });

  const stats = statsQuery.data;

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Typography.Title level={4} style={{ margin: 0 }}>
          Обзор
        </Typography.Title>
        <Button
          icon={<ReloadOutlined />}
          loading={statsQuery.isFetching}
          onClick={() => {
            void statsQuery.refetch();
          }}
        >
          Обновить
        </Button>
      </div>

      {statsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="Не удалось загрузить статистику"
          description={apiErrorMessage(statsQuery.error)}
          action={
            <Button
              size="small"
              onClick={() => {
                void statsQuery.refetch();
              }}
            >
              Повторить
            </Button>
          }
        />
      ) : !stats ? (
        <Card>
          <Skeleton active paragraph={{ rows: 8 }} />
        </Card>
      ) : (
        <>
          <Row gutter={[16, 16]}>
            <Col xs={24} sm={12} lg={8} xl={6}>
              <StatCard
                title="Киоски"
                value={stats.kiosks.online}
                suffix={`/ ${stats.kiosks.total}`}
                icon={<DesktopOutlined />}
              />
            </Col>
            <Col xs={24} sm={12} lg={8} xl={6}>
              <StatCard
                title="Пресеты"
                value={stats.presets}
                icon={<AppstoreOutlined />}
              />
            </Col>
            <Col xs={24} sm={12} lg={8} xl={6}>
              <StatCard
                title="Блюда меню"
                value={stats.menu_items}
                icon={<DatabaseOutlined />}
              />
            </Col>
            <Col xs={24} sm={12} lg={8} xl={6}>
              <StatCard
                title="Медиа"
                value={stats.media}
                icon={<PictureOutlined />}
              />
            </Col>
            <Col xs={24} sm={12} lg={8} xl={6}>
              <StatCard
                title="Пользователи"
                value={stats.users}
                icon={<TeamOutlined />}
              />
            </Col>
            <Col xs={24} sm={12} lg={8} xl={6}>
              <StatCard
                title="События за 24 ч"
                value={stats.events_24h}
                icon={<FileTextOutlined />}
              />
            </Col>
            <Col xs={24} sm={12} lg={8} xl={6}>
              <StatCard
                title="Ошибки за 24 ч"
                value={stats.errors_24h}
                icon={<AlertOutlined />}
                danger={stats.errors_24h > 0}
              />
            </Col>
            <Col xs={24} sm={12} lg={8} xl={6}>
              <StatCard
                title="Ответы форм"
                value={stats.form_submissions}
                icon={<ProfileOutlined />}
              />
            </Col>
            <Col xs={24} sm={12} lg={8} xl={6}>
              <StatCard
                title="Шаблоны"
                value={stats.templates}
                icon={<BlockOutlined />}
              />
            </Col>
          </Row>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={14}>
              <Card
                title="Последние события"
                extra={<Link to="/logs">Все события</Link>}
              >
                <Table<RecentEvent>
                  rowKey="id"
                  size="small"
                  columns={EVENT_COLUMNS}
                  dataSource={stats.recent_events}
                  pagination={false}
                />
              </Card>
            </Col>
            <Col xs={24} lg={10}>
              <Card title="Быстрые ссылки">
                <Space wrap size={[8, 8]}>
                  {QUICK_LINKS.map((item) => (
                    <Link key={item.path} to={item.path}>
                      <Button icon={item.icon}>{item.label}</Button>
                    </Link>
                  ))}
                </Space>
              </Card>
            </Col>
          </Row>
        </>
      )}
    </Space>
  );
}

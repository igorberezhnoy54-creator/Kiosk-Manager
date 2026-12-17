// Страница «Клиенты» (admin): скачивание клиентских приложений для
// терминалов-киосков. GET /api/clients — список доступных загрузок;
// кнопка «Скачать» — GET /api/clients/download/{filename} (blob + a.download).
// kind: "installer" — готовый пакет (RED OS); "source" — исходный код
// (Windows/Android, требует сборки на машине пользователя).
import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Space,
  Tag,
  Typography,
} from 'antd';
import {
  AndroidOutlined,
  DesktopOutlined,
  DownloadOutlined,
  LinuxOutlined,
} from '@ant-design/icons';
import { api } from '../api/client';
import type { ClientDownload, ClientListResponse } from '../types';
import { apiErrorMessage } from '../utils/format';

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

const PLATFORM_ICON: Record<string, ReactNode> = {
  redos: <LinuxOutlined />,
  windows: <DesktopOutlined />,
  android: <AndroidOutlined />,
};

export default function Clients() {
  const { message } = AntdApp.useApp();

  const clientsQuery = useQuery({
    queryKey: ['clients'],
    queryFn: async () => (await api.get<ClientListResponse>('/clients')).data,
  });
  const clients = clientsQuery.data?.clients ?? [];

  const handleDownload = async (client: ClientDownload) => {
    try {
      const response = await api.get<Blob>(
        `/clients/download/${encodeURIComponent(client.filename)}`,
        { responseType: 'blob' },
      );
      const url = URL.createObjectURL(new Blob([response.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = client.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      message.error(apiErrorMessage(error));
    }
  };

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Title level={4} style={{ margin: 0 }}>
        Клиенты
      </Typography.Title>
      <Typography.Text type="secondary">
        Клиентские приложения для терминалов-киосков: Windows (NSIS .exe),
        Android (APK) и полноценное приложение для RED OS / Linux
        (tar.gz + install.sh: /opt + systemd-автозапуск). Адрес сервера
        вводится вручную после установки (экран настройки при первом
        запуске). Хранится только актуальная версия.
      </Typography.Text>

      {clientsQuery.isError ? (
        <Alert
          type="error"
          showIcon
          message="Не удалось загрузить список клиентов"
          description={apiErrorMessage(clientsQuery.error)}
          action={
            <Button
              size="small"
              onClick={() => {
                void clientsQuery.refetch();
              }}
            >
              Повторить
            </Button>
          }
        />
      ) : clients.length === 0 ? (
        <Card loading={clientsQuery.isFetching}>
          <Typography.Text type="secondary">
            Нет доступных загрузок
          </Typography.Text>
        </Card>
      ) : (
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          {clients.map((client) => (
            <Card key={client.filename}>
              <Space direction="vertical" size="small" style={{ width: '100%' }}>
                <Space wrap>
                  <Typography.Title level={5} style={{ margin: 0 }}>
                    {PLATFORM_ICON[client.platform]} {client.label}
                  </Typography.Title>
                  <Tag>v{client.version}</Tag>
                  {client.kind === 'installer' ? (
                    <Tag color="green">Готовый пакет</Tag>
                  ) : (
                    <Tag color="blue">Исходный код</Tag>
                  )}
                  <Typography.Text type="secondary">
                    {formatSize(client.size)}
                  </Typography.Text>
                </Space>
                <Typography.Text type="secondary">{client.notes}</Typography.Text>
                <div>
                  <Button
                    type="primary"
                    icon={<DownloadOutlined />}
                    onClick={() => {
                      void handleDownload(client);
                    }}
                  >
                    Скачать
                  </Button>
                </div>
              </Space>
            </Card>
          ))}
        </Space>
      )}
    </Space>
  );
}

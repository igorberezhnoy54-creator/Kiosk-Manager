import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App as AntdApp,
  Button,
  Popconfirm,
  Space,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd';
import { DeleteOutlined, UploadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import type { UploadProps } from 'antd';
import { api } from '../api/client';
import type { MediaItem } from '../types';
import { apiErrorMessage, formatBytes, formatDateTime } from '../utils/format';

const MAX_UPLOAD_BYTES = 200 * 1024 * 1024;

export default function MediaPage() {
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();

  const mediaQuery = useQuery({
    queryKey: ['media'],
    queryFn: async () => (await api.get<MediaItem[]>('/media')).data,
  });

  const uploadMutation = useMutation({
    mutationFn: async (file: File) => {
      const formData = new FormData();
      formData.append('file', file);
      const { data } = await api.post<MediaItem>('/media', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return data;
    },
    onSuccess: (item) => {
      void queryClient.invalidateQueries({ queryKey: ['media'] });
      message.success(`Загружено: ${item.original_name}`);
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (itemId: string) => {
      await api.delete(`/media/${itemId}`);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['media'] });
      message.success('Медиа удалено');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const uploadProps: UploadProps = {
    accept: 'image/*,video/*',
    showUploadList: false,
    beforeUpload: (file) => {
      if (file.size > MAX_UPLOAD_BYTES) {
        message.error('Файл больше 200 MB');
        return Upload.LIST_IGNORE;
      }
      return true;
    },
    customRequest: ({ file }) => {
      uploadMutation.mutate(file as File);
    },
  };

  const columns: ColumnsType<MediaItem> = [
    {
      title: 'Превью',
      key: 'thumb',
      width: 80,
      render: (_: unknown, record: MediaItem) =>
        record.mime_type.startsWith('image/') ? (
          <img
            src={record.url ?? `/media/${record.filename}`}
            alt=""
            className="media-table-thumb"
          />
        ) : (
          '—'
        ),
    },
    {
      title: 'Файл',
      dataIndex: 'filename',
      key: 'filename',
      ellipsis: true,
    },
    {
      title: 'Исходное имя',
      dataIndex: 'original_name',
      key: 'original_name',
      ellipsis: true,
    },
    {
      title: 'MIME',
      dataIndex: 'mime_type',
      key: 'mime_type',
      render: (mime: string) => <Tag>{mime}</Tag>,
    },
    {
      title: 'Размер',
      dataIndex: 'size_bytes',
      key: 'size_bytes',
      render: (size: number) => formatBytes(size),
    },
    {
      title: 'Загружено',
      dataIndex: 'created_at',
      key: 'created_at',
      render: (value: string) => formatDateTime(value),
    },
    {
      title: 'Действия',
      key: 'actions',
      width: 130,
      render: (_: unknown, record: MediaItem) => (
        <Popconfirm
          title="Удалить медиа?"
          description={`«${record.original_name}» будет удалено с диска.`}
          onConfirm={() => deleteMutation.mutate(record.id)}
          okText="Удалить"
          cancelText="Отмена"
        >
          <Button size="small" danger icon={<DeleteOutlined />}>
            Удалить
          </Button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Space wrap>
        <Typography.Title level={4} style={{ margin: 0 }}>
          Медиа
        </Typography.Title>
        <Upload {...uploadProps}>
          <Button type="primary" icon={<UploadOutlined />} loading={uploadMutation.isPending}>
            Загрузить файл
          </Button>
        </Upload>
        <Typography.Text type="secondary">
          Допустимы image/* и video/*, максимум 200 MB на файл.
        </Typography.Text>
      </Space>
      <Table<MediaItem>
        rowKey="id"
        columns={columns}
        dataSource={mediaQuery.data ?? []}
        loading={mediaQuery.isFetching}
        pagination={{ pageSize: 10 }}
      />
    </Space>
  );
}
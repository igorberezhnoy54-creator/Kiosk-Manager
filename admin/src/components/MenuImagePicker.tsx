// Выбор фото блюда: список загруженных медиа (только image/*) + быстрая
// загрузка нового файла. Паттерн — как у MediaPicker, но с фильтром по
// mime_type и без видео. Используется в модалке страницы «Меню столовой».
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App as AntdApp, Button, Select, Space, Upload } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { UploadProps } from 'antd';
import { api } from '../api/client';
import type { MediaItem } from '../types';
import { apiErrorMessage } from '../utils/format';

interface MenuImagePickerProps {
  value?: string | null;
  onChange?: (mediaId: string | null) => void;
}

export default function MenuImagePicker({
  value,
  onChange,
}: MenuImagePickerProps) {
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
      onChange?.(item.id);
      message.success('Изображение загружено');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const uploadProps: UploadProps = {
    accept: 'image/*',
    showUploadList: false,
    customRequest: ({ file }) => {
      uploadMutation.mutate(file as File);
    },
  };

  const images = (mediaQuery.data ?? []).filter((m) =>
    m.mime_type.startsWith('image/'),
  );
  const selected = images.find((m) => m.id === value);

  return (
    <Space direction="vertical" style={{ width: '100%' }}>
      <Space wrap>
        <Select
          style={{ minWidth: 220 }}
          placeholder="Выберите изображение блюда"
          allowClear
          loading={mediaQuery.isFetching}
          value={value ?? undefined}
          options={images.map((m) => ({
            value: m.id,
            label: m.original_name,
          }))}
          onChange={(mediaId?: string) => onChange?.(mediaId ?? null)}
        />
        <Upload {...uploadProps}>
          <Button icon={<UploadOutlined />} loading={uploadMutation.isPending}>
            Загрузить
          </Button>
        </Upload>
      </Space>
      {selected && (
        <img
          src={selected.url ?? `/media/${selected.filename}`}
          alt={selected.original_name}
          className="media-thumb"
        />
      )}
    </Space>
  );
}
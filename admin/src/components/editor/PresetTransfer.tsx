// Операции с пресетом в тулбаре редактора (v1.1.1): «Просмотр» (веб-киоск
// с этим пресетом), «Экспорт»/«Импорт» JSON (резервная копия и перенос
// между серверами). Импорт грузит состояние в редактор — сохранение
// подтверждает пользователь.
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { App as AntdApp, Button, Space, Tooltip } from 'antd';
import {
  DownloadOutlined,
  EyeOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import type { PresetExport } from './presetTransfer';
import { downloadPresetJson, parsePresetJson } from './presetTransfer';

interface PresetTransferProps {
  presetId: string;
  presetName: string;
  orientation: PresetExport['orientation'];
  grid: PresetExport['grid'];
  slots: PresetExport['slots'];
  onImport: (data: PresetExport) => void;
}

export default function PresetTransfer({
  presetId,
  presetName,
  orientation,
  grid,
  slots,
  onImport,
}: PresetTransferProps) {
  const navigate = useNavigate();
  const { message } = AntdApp.useApp();
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Сброс value: повторный выбор того же файла снова даёт change.
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = parsePresetJson(String(reader.result ?? ''));
      if (!result.ok) {
        message.error(result.error);
        return;
      }
      onImport(result.data);
      message.success('Пресет импортирован — проверьте и нажмите «Сохранить»');
    };
    reader.onerror = () => message.error('Не удалось прочитать файл');
    reader.readAsText(file);
  };

  return (
    <Space size={6}>
      <Tooltip title="Открыть веб-киоск с этим пресетом (новая вкладка не нужна — переход по deep-link)">
        <Button
          icon={<EyeOutlined />}
          onClick={() =>
            navigate(`/display?preset=${encodeURIComponent(presetId)}`)
          }
        >
          Просмотр
        </Button>
      </Tooltip>
      <Tooltip title="Скачать пресет в JSON (резервная копия)">
        <Button
          icon={<DownloadOutlined />}
          onClick={() =>
            downloadPresetJson(presetName, orientation, grid, slots)
          }
        >
          Экспорт
        </Button>
      </Tooltip>
      <Tooltip title="Загрузить пресет из JSON-файла">
        <Button icon={<UploadOutlined />} onClick={() => fileRef.current?.click()}>
          Импорт
        </Button>
      </Tooltip>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        style={{ display: 'none' }}
        onChange={handleFile}
      />
    </Space>
  );
}

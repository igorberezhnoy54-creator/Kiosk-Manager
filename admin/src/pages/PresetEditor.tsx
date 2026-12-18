// Свободный WYSIWYG-редактор пресетов (kiosk/docs/FEATURE-freeform-editor.md §4).
// Канвас с drag-and-drop, resize, слоями, инспектором и палитрой элементов.
// Позиционирование — проценты (0–100) канваса; сохранение — PATCH /presets/{id}
// со slots {row:null, col:null, x, y, width, height, z_index, ...}.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  App as AntdApp,
  Alert,
  Button,
  Input,
  Space,
  Spin,
  Switch,
  Tooltip,
} from 'antd';
import {
  ArrowLeftOutlined,
  RedoOutlined,
  SaveOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { api } from '../api/client';
import type {
  MediaItem,
  Orientation,
  Preset,
  PresetDetail,
  PresetGrid,
  Slot,
  SlotSavePayload,
  SlotType,
} from '../types';
import OrientationToggle from '../components/OrientationToggle';
import EditorCanvas from '../components/editor/EditorCanvas';
import ElementPalette from '../components/editor/ElementPalette';
import Inspector from '../components/editor/Inspector';
import LayersPanel from '../components/editor/LayersPanel';
import { useHistoryState } from '../components/editor/useHistoryState';
import { useEditorHotkeys } from '../components/editor/useEditorHotkeys';
import {
  clamp,
  clampGeometryPatch,
  createSlot,
  normalizeSlotsForEditing,
  reorderLayer,
  slotToPayload,
} from '../components/editor/layout';
import type { GeometryPatch, LayerAction } from '../components/editor/layout';
import PresetTransfer from '../components/editor/PresetTransfer';
import type { PresetExport } from '../components/editor/presetTransfer';
import { apiErrorMessage } from '../utils/format';

export default function PresetEditor() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { message } = AntdApp.useApp();

  const presetQuery = useQuery({
    queryKey: ['preset', id],
    queryFn: async () => (await api.get<PresetDetail>(`/presets/${id}`)).data,
    enabled: Boolean(id),
  });

  const mediaQuery = useQuery({
    queryKey: ['media'],
    queryFn: async () => (await api.get<MediaItem[]>('/media')).data,
  });

  const history = useHistoryState<Slot[]>([]);
  const slots = history.value;

  const [orientation, setOrientation] = useState<Orientation>('landscape');
  const [grid, setGrid] = useState<PresetGrid>({ cols: 1, rows: 1 });
  const [presetName, setPresetName] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snap, setSnap] = useState(false);

  const preset = presetQuery.data;

  // Загрузка пресета: legacy grid-слоты конвертируются в free-form
  // (FEATURE-freeform-editor.md §4 «Конвертация grid→free при открытии»).
  useEffect(() => {
    if (!preset) return;
    setOrientation(preset.orientation);
    setGrid(preset.grid);
    setPresetName(preset.name);
    setSelectedId(null);
    history.reset(normalizeSlotsForEditing(preset.slots ?? [], preset.grid));
    // history.reset стабилен (useCallback без зависимостей).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  const mediaItems = useMemo(() => mediaQuery.data ?? [], [mediaQuery.data]);

  const resolveMediaUrl = useCallback(
    (mediaId: unknown): string | undefined => {
      const key = String(mediaId ?? '');
      const item = mediaItems.find((m) => m.id === key);
      return item ? item.url ?? `/media/${item.filename}` : undefined;
    },
    [mediaItems],
  );

  const slideshowMedia = useMemo(
    () =>
      mediaItems.map((m) => ({
        id: m.id,
        url: m.url ?? `/media/${m.filename}`,
      })),
    [mediaItems],
  );

  // --- Операции со слотами ---

  const addSlot = useCallback(
    (type: SlotType) => {
      // Слот создаётся вне updater'а (идемпотентность при StrictMode);
      // z_index вычисляется от текущего стека слоёв.
      const slot = createSlot(type, 0);
      history.set((prev) => {
        const maxZ = prev.reduce((max, s) => Math.max(max, s.z_index ?? 0), -1);
        return [...prev, { ...slot, z_index: maxZ + 1 }];
      });
      setSelectedId(slot.id ?? null);
    },
    [history],
  );

  const deleteSlot = useCallback(
    (slotId: string) => {
      history.set((prev) => prev.filter((s) => s.id !== slotId));
      setSelectedId((cur) => (cur === slotId ? null : cur));
    },
    [history],
  );

  // Дублирование слота (Ctrl+D / инспектор): копия со смещением +3%,
  // новый id, z_index поверх стека.
  const duplicateSlot = useCallback(
    (slotId: string) => {
      const source = slots.find((s) => s.id === slotId);
      if (!source) return;
      const maxZ = slots.reduce((max, s) => Math.max(max, s.z_index ?? 0), -1);
      const width = clamp(source.width ?? 30, 5, 100);
      const height = clamp(source.height ?? 30, 5, 100);
      const copy: Slot = {
        ...source,
        id: `dup-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e5)}`,
        x: clamp((source.x ?? 0) + 3, 0, 100 - width),
        y: clamp((source.y ?? 0) + 3, 0, 100 - height),
        z_index: maxZ + 1,
      };
      history.set((prev) => [...prev, copy]);
      setSelectedId(copy.id ?? null);
    },
    [history, slots],
  );

  // Геометрия из инспектора (с записью в историю).
  const patchGeometry = useCallback(
    (slotId: string, patch: GeometryPatch) => {
      history.set((prev) =>
        prev.map((s) =>
          s.id === slotId ? { ...s, ...clampGeometryPatch(s, patch) } : s,
        ),
      );
    },
    [history],
  );

  // Геометрия во время drag/resize (без записи в историю: жест
  // фиксируется один раз через onGestureStart).
  const applyGestureGeometry = useCallback(
    (slotId: string, patch: GeometryPatch) => {
      history.setWithoutHistory((prev) =>
        prev.map((s) =>
          s.id === slotId ? { ...s, ...clampGeometryPatch(s, patch) } : s,
        ),
      );
    },
    [history],
  );

  const patchContent = useCallback(
    (slotId: string, patch: Record<string, unknown>) => {
      history.setWithoutHistory((prev) =>
        prev.map((s) =>
          s.id === slotId ? { ...s, content: { ...s.content, ...patch } } : s,
        ),
      );
    },
    [history],
  );

  const layerAction = useCallback(
    (slotId: string, action: LayerAction) => {
      history.set((prev) => reorderLayer(prev, slotId, action));
    },
    [history],
  );

  // Загрузка пресета из JSON-файла (импорт): заменяет состояние редактора
  // (с очисткой истории); сохранение подтверждает пользователь кнопкой
  // «Сохранить».
  const importPreset = useCallback(
    (data: PresetExport) => {
      setPresetName(data.name);
      setOrientation(data.orientation);
      setGrid(data.grid);
      setSelectedId(null);
      history.reset(normalizeSlotsForEditing(data.slots, data.grid));
    },
    [history],
  );

  // --- Горячие клавиши (useEditorHotkeys): undo/redo, дублирование
  // (Ctrl+D), удаление, точная подгонка стрелками. ---
  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      if (!selectedId) return;
      const source = slots.find((s) => s.id === selectedId);
      if (source) {
        patchGeometry(selectedId, {
          x: (source.x ?? 0) + dx,
          y: (source.y ?? 0) + dy,
        });
      }
    },
    [selectedId, slots, patchGeometry],
  );

  useEditorHotkeys({
    history,
    selectedId,
    onDelete: deleteSlot,
    onDuplicate: duplicateSlot,
    onNudge: nudgeSelected,
  });

  // --- Сохранение: PATCH /presets/{id} (полная замена slots) ---
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!id || !preset) throw new Error('ID пресета не определён');
      const saveName = presetName.trim() || preset.name;
      const payload: {
        name: string;
        orientation: Orientation;
        grid: PresetGrid;
        slots: SlotSavePayload[];
      } = {
        name: saveName,
        orientation,
        grid,
        slots: slots.map((s, index) => slotToPayload(s, index)),
      };
      return (await api.patch<Preset>(`/presets/${id}`, payload)).data;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['preset', id] });
      void queryClient.invalidateQueries({ queryKey: ['presets'] });
      message.success('Пресет сохранён');
    },
    onError: (error) => {
      message.error(apiErrorMessage(error));
    },
  });

  const selectedSlot = useMemo(
    () => slots.find((s) => s.id === selectedId) ?? null,
    [slots, selectedId],
  );

  if (presetQuery.isLoading) {
    return (
      <div style={{ textAlign: 'center', padding: 48 }}>
        <Spin size="large" />
      </div>
    );
  }
  if (!preset) {
    return <Alert type="warning" showIcon message="Пресет не найден" />;
  }

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <div className="editor-toolbar">
        <Space wrap>
          <Button
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate('/presets')}
          >
            К списку
          </Button>
          <Input
            className="editor-name-input"
            style={{ width: 240 }}
            placeholder="Имя пресета"
            value={presetName}
            onChange={(event) => setPresetName(event.target.value)}
          />
          <OrientationToggle value={orientation} onChange={setOrientation} />
          <Space size={6}>
            <Switch size="small" checked={snap} onChange={setSnap} />
            <span>Привязка к сетке (5%)</span>
          </Space>
          <Tooltip title="Отменить (Ctrl+Z)">
            <Button
              icon={<UndoOutlined />}
              disabled={!history.canUndo}
              onClick={history.undo}
            />
          </Tooltip>
          <Tooltip title="Повторить (Ctrl+Shift+Z)">
            <Button
              icon={<RedoOutlined />}
              disabled={!history.canRedo}
              onClick={history.redo}
            />
          </Tooltip>
          <PresetTransfer
            presetId={id ?? ''}
            presetName={presetName}
            orientation={orientation}
            grid={grid}
            slots={slots}
            onImport={importPreset}
          />
        </Space>
        <Button
          type="primary"
          icon={<SaveOutlined />}
          loading={saveMutation.isPending}
          onClick={() => saveMutation.mutate()}
        >
          Сохранить
        </Button>
      </div>

      <div className="editor-layout">
        <aside className="editor-side">
          <ElementPalette onAdd={addSlot} />
          <LayersPanel
            slots={slots}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onLayerAction={layerAction}
          />
        </aside>
        <main className="editor-center">
          <EditorCanvas
            slots={slots}
            orientation={orientation}
            snap={snap}
            selectedId={selectedId}
            resolveMediaUrl={resolveMediaUrl}
            slideshowMedia={slideshowMedia}
            onSelect={setSelectedId}
            onGestureStart={history.commit}
            onSlotGeometry={applyGestureGeometry}
          />
        </main>
        <aside className="editor-side">
          <Inspector
            slot={selectedSlot}
            media={mediaQuery.data}
            onPatchGeometry={patchGeometry}
            onPatchContent={patchContent}
            onLayerAction={layerAction}
            onDuplicate={duplicateSlot}
            onDelete={deleteSlot}
          />
        </aside>
      </div>
    </Space>
  );
}
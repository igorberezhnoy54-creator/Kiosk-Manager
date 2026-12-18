// Свободный WYSIWYG-редактор пресетов (kiosk/docs/FEATURE-freeform-editor.md §4,
// FEATURE-pages.md — страницы пресета). Канвас с drag-and-drop, resize,
// слоями, инспектором, палитрой элементов и панелеУ страниц. Позиционирование
// — проценты (0–100) канваса; сохранение — PATCH /presets/{id} с {name,
// orientation, grid, pages}. Состояние страниц и история — usePresetPages.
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
  SlotType,
} from '../types';
import OrientationToggle from '../components/OrientationToggle';
import EditorCanvas from '../components/editor/EditorCanvas';
import ElementPalette from '../components/editor/ElementPalette';
import Inspector from '../components/editor/Inspector';
import LayersPanel from '../components/editor/LayersPanel';
import PagesPanel from '../components/editor/PagesPanel';
import PresetTransfer from '../components/editor/PresetTransfer';
import type { PresetExport } from '../components/editor/presetTransfer';
import { usePresetPages } from '../components/editor/usePresetPages';
import { useEditorHotkeys } from '../components/editor/useEditorHotkeys';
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

  const preset = presetQuery.data;

  // Страницы, слоты активной страницы, операции и история (usePresetPages).
  const {
    pages,
    activeIndex,
    activeSlots,
    setActiveIndex,
    addSlot,
    deleteSlot,
    patchGeometry,
    applyGestureGeometry,
    patchContent,
    layerAction,
    duplicateSlot,
    addPage,
    removePage,
    movePage,
    renamePage,
    setDuration,
    importPages,
    toSavePages,
    canUndo,
    canRedo,
    undo,
    redo,
    commit,
  } = usePresetPages(preset);

  const [orientation, setOrientation] = useState<Orientation>('landscape');
  const [grid, setGrid] = useState<PresetGrid>({ cols: 1, rows: 1 });
  const [presetName, setPresetName] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snap, setSnap] = useState(false);

  // Загрузка пресета: ориентация/сетка/имя (страницы — внутри usePresetPages;
  // legacy grid-слоты конвертируются в free-form при открытии).
  useEffect(() => {
    if (!preset) return;
    setOrientation(preset.orientation);
    setGrid(preset.grid);
    setPresetName(preset.name);
    setSelectedId(null);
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

  // --- Обёртки операций (выбор элемента живёт здесь) ---

  const handleAddSlot = useCallback(
    (type: SlotType) => {
      const newId = addSlot(type);
      if (newId) setSelectedId(newId);
    },
    [addSlot],
  );

  const handleDeleteSlot = useCallback(
    (slotId: string) => {
      deleteSlot(slotId);
      setSelectedId((cur) => (cur === slotId ? null : cur));
    },
    [deleteSlot],
  );

  const handleDuplicateSlot = useCallback(
    (slotId: string) => {
      const newId = duplicateSlot(slotId);
      if (newId) setSelectedId(newId);
    },
    [duplicateSlot],
  );

  // Переключение страницы — выбор элемента сбрасывается (выбор принадлежит
  // странице).
  const handleSelectPage = useCallback(
    (index: number) => {
      setActiveIndex(index);
      setSelectedId(null);
    },
    [setActiveIndex],
  );

  const handleRemovePage = useCallback(
    (index: number) => {
      removePage(index);
      setSelectedId(null);
    },
    [removePage],
  );

  // Точная подгонка выбранного элемента стрелками (хоткеи).
  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      if (!selectedId) return;
      const source = activeSlots.find((s) => s.id === selectedId);
      if (source) {
        patchGeometry(selectedId, {
          x: (source.x ?? 0) + dx,
          y: (source.y ?? 0) + dy,
        });
      }
    },
    [selectedId, activeSlots, patchGeometry],
  );

  // --- Горячие клавиши: undo/redo, Ctrl+D, Delete, стрелки ---
  useEditorHotkeys({
    undo,
    redo,
    selectedId,
    onDelete: handleDeleteSlot,
    onDuplicate: handleDuplicateSlot,
    onNudge: nudgeSelected,
  });

  // --- Импорт пресета из JSON (страницы загружаются в редактор) ---
  const importPreset = useCallback(
    (data: PresetExport) => {
      setPresetName(data.name);
      setOrientation(data.orientation);
      setGrid(data.grid);
      setSelectedId(null);
      importPages(data.pages, data.grid);
    },
    [importPages],
  );

  // --- Сохранение: PATCH /presets/{id} (страницы со слотами) ---
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!id || !preset) throw new Error('ID пресета не определён');
      const saveName = presetName.trim() || preset.name;
      const payload = {
        name: saveName,
        orientation,
        grid,
        pages: toSavePages(),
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
    () => activeSlots.find((s) => s.id === selectedId) ?? null,
    [activeSlots, selectedId],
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
              disabled={!canUndo}
              onClick={undo}
            />
          </Tooltip>
          <Tooltip title="Повторить (Ctrl+Shift+Z)">
            <Button
              icon={<RedoOutlined />}
              disabled={!canRedo}
              onClick={redo}
            />
          </Tooltip>
          <PresetTransfer
            presetId={id ?? ''}
            presetName={presetName}
            orientation={orientation}
            grid={grid}
            pages={pages.map((page) => ({
              name: page.name,
              duration_sec: page.duration_sec,
              slots: page.slots,
            }))}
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
          <ElementPalette onAdd={handleAddSlot} />
          <PagesPanel
            pages={pages}
            activeIndex={activeIndex}
            onSelect={handleSelectPage}
            onAdd={addPage}
            onRemove={handleRemovePage}
            onMove={movePage}
            onRename={renamePage}
            onDuration={setDuration}
          />
          <LayersPanel
            slots={activeSlots}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onLayerAction={layerAction}
          />
        </aside>
        <main className="editor-center">
          <EditorCanvas
            slots={activeSlots}
            orientation={orientation}
            snap={snap}
            selectedId={selectedId}
            resolveMediaUrl={resolveMediaUrl}
            slideshowMedia={slideshowMedia}
            onSelect={setSelectedId}
            onGestureStart={commit}
            onSlotGeometry={applyGestureGeometry}
          />
        </main>
        <aside className="editor-side">
          <Inspector
            slot={selectedSlot}
            media={mediaQuery.data}
            pages={pages.map((page) => ({ name: page.name }))}
            onPatchGeometry={patchGeometry}
            onPatchContent={patchContent}
            onLayerAction={layerAction}
            onDuplicate={handleDuplicateSlot}
            onDelete={handleDeleteSlot}
          />
        </aside>
      </div>
    </Space>
  );
}

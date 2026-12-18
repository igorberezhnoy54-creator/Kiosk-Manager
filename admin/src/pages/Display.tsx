import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button, Select, Space, Tooltip, Typography } from 'antd';
import {
  ArrowLeftOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  LogoutOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { api } from '../api/client';
import { useAuth } from '../auth/AuthContext';
import SlotRenderer from '../components/SlotRenderer';
import {
  gridSlotToFree,
  isFreeFormSlot,
} from '../components/editor/layout';
import type { SlotType } from '../types';
import { useFitCanvas } from '../utils/useFitCanvas';
import { usePageRotation } from '../utils/usePageRotation';

// Payload веб-вьюера (GET /api/display/presets/{id}) — тот же формат,
// что и клиентский GET /api/client/preset: {preset, slots, media}.
interface DisplayPresetInfo {
  id: string;
  name: string;
  orientation: 'landscape' | 'portrait';
  grid: { cols: number; rows: number };
  updated_at: string;
}

interface DisplaySlot {
  id?: string;
  // Legacy grid-позиция; для free-form слотов row/col = null
  // (kiosk/docs/FEATURE-freeform-editor.md §1).
  row?: number | null;
  col?: number | null;
  // Free-form позиционирование: проценты (0–100) канваса.
  x?: number | null;
  y?: number | null;
  width?: number | null;
  height?: number | null;
  z_index?: number;
  // Типы слотов (включая виджеты) — из общих типов админки.
  type: SlotType;
  content: Record<string, unknown>;
}

interface DisplayMedia {
  id: string;
  url: string;
  mime: string;
}

// Страница пресета (FEATURE-pages.md): самостоятельный экран со своими
// слотами и таймером автопереключения (duration_sec, сек.; 0 — выкл).
interface DisplayPage {
  id: string | null;
  name: string;
  duration_sec: number;
  slots: DisplaySlot[];
}

interface DisplayPayload {
  preset: DisplayPresetInfo | null;
  pages?: DisplayPage[];
  slots: DisplaySlot[];
  media: DisplayMedia[];
}

// v1.1.0: опрос 30с → 20с — пресеты отрабатывают быстрее (паритет с
// нативными клиентами Windows/Android).
const POLL_INTERVAL_MS = 20_000;
const CONTROLS_HIDE_MS = 4_000;

export default function Display() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // Стек экранов сессии (FEATURE-interactive-screens.md §1): goto_preset
  // кладёт текущий пресет в стек, кнопка «Назад» возвращает к нему.
  const [navStack, setNavStack] = useState<string[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimer = useRef<number | null>(null);
  const [searchParams] = useSearchParams();
  const appliedPresetParam = useRef(false);

  const presetsQuery = useQuery({
    queryKey: ['display', 'presets'],
    queryFn: async () =>
      (await api.get<DisplayPresetInfo[]>('/display/presets')).data,
    refetchInterval: POLL_INTERVAL_MS,
  });

  // Автовыбор первого пресета, пока не выбран свой.
  useEffect(() => {
    if (
      !selectedId &&
      presetsQuery.data &&
      presetsQuery.data.length > 0
    ) {
      setSelectedId(presetsQuery.data[0].id);
    }
  }, [presetsQuery.data, selectedId]);

  // Deep-link из кнопки «Просмотр» редактора (/display?preset=<id>):
  // применяем один раз после загрузки списка пресетов (ref защищает
  // ручной выбор от автообновлений списка).
  useEffect(() => {
    const wanted = searchParams.get('preset');
    if (appliedPresetParam.current || !wanted) return;
    if (presetsQuery.data?.some((p) => p.id === wanted)) {
      setSelectedId(wanted);
      appliedPresetParam.current = true;
    }
  }, [searchParams, presetsQuery.data]);

  const contentQuery = useQuery({
    queryKey: ['display', 'content', selectedId],
    queryFn: async () =>
      (
        await api.get<DisplayPayload>(`/display/presets/${selectedId}`)
      ).data,
    enabled: Boolean(selectedId),
    refetchInterval: POLL_INTERVAL_MS,
  });

  const payload = contentQuery.data;
  const preset = payload?.preset ?? null;

  // Страницы: payload.pages; фолбэк — верхние slots как единственная
  // страница (старый payload / дед-путь бэкенда).
  const pages = useMemo<DisplayPage[]>(() => {
    if (payload?.pages && payload.pages.length > 0) return payload.pages;
    return [
      { id: null, name: '', duration_sec: 0, slots: payload?.slots ?? [] },
    ];
  }, [payload]);

  // Ротация страниц: таймер (duration_sec текущей страницы), переходы с
  // циклом с последней на первую, videoEnd видео текущей страницы.
  // Сброс на первую — при смене пресета (resetKey=selectedId).
  const rotation = usePageRotation(pages, true, selectedId);
  const activePage = pages[rotation.pageIndex] ?? pages[0];

  // Канвас вьюера: aspect ratio по ориентации, вписан в экран.
  const fit = useFitCanvas(preset?.orientation ?? 'landscape');

  const mediaMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of payload?.media ?? []) map.set(m.id, m.url);
    return map;
  }, [payload]);

  const resolveMediaUrl = (mediaId: unknown): string | undefined => {
    const id = String(mediaId ?? '');
    return id ? mediaMap.get(id) : undefined;
  };

  // goto_preset: загрузить целевой пресет GET /display/presets/{id}
  // (через contentQuery по selectedId) и переключить на него; текущий
  // экран — в стек для кнопки «Назад».
  const handleGotoPreset = (presetId: string) => {
    if (!presetId || presetId === selectedId) return;
    if (selectedId) {
      setNavStack((prev) => [...prev, selectedId]);
    }
    setSelectedId(presetId);
  };

  // Кнопка «Назад»: последний экран из стека становится текущим.
  const handleBack = () => {
    if (navStack.length === 0) return;
    const next = [...navStack];
    const target = next.pop();
    if (!target) return;
    setNavStack(next);
    setSelectedId(target);
  };

  // Free-form-режим: хотя бы один слот с x/y/width/height → абсолютное
  // позиционирование (FEATURE-freeform-editor.md §3). Legacy grid-слоты
  // в этом режиме конвертируются в проценты по grid пресета. Слоты —
  // АКТИВНОЙ страницы (FEATURE-pages.md).
  const allSlots = activePage?.slots ?? [];
  const hasFreeform = allSlots.some((slot) => isFreeFormSlot(slot));
  const fallbackGrid = preset?.grid ?? { cols: 1, rows: 1 };
  const freeformSlots = useMemo(() => {
    if (!hasFreeform) return [];
    const resolved = allSlots.map((slot) =>
      isFreeFormSlot(slot)
        ? slot
        : { ...slot, ...gridSlotToFree(slot, fallbackGrid) },
    );
    return [...resolved].sort((a, b) => (a.z_index ?? 0) - (b.z_index ?? 0));
    // fallbackGrid создаётся заново на каждый рендер — зависим от полей.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allSlots, hasFreeform, preset?.grid.cols, preset?.grid.rows]);

  const slideshowMedia = payload?.media ?? [];

  const renderSlotContent = (slot: DisplaySlot) => (
    <SlotRenderer
      slot={slot}
      resolveMediaUrl={resolveMediaUrl}
      slideshowMedia={slideshowMedia}
      interactive
      onGotoPreset={handleGotoPreset}
      onGotoPage={rotation.gotoPage}
      onVideoEnd={rotation.next}
    />
  );

  // Автоскрытие контролов: показать при движении мыши, спрятать через
  // CONTROLS_HIDE_MS бездействия.
  const showControls = () => {
    setControlsVisible(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(
      () => setControlsVisible(false),
      CONTROLS_HIDE_MS,
    );
  };

  useEffect(() => {
    showControls();
    return () => {
      if (hideTimer.current) window.clearTimeout(hideTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () =>
      document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  // Legacy grid-режим: поиск слота по (row, col) в АКТИВНОЙ странице
  // (FEATURE-pages.md) — не в верхних slots (они всегда первая страница).
  const slotAt = (row: number, col: number): DisplaySlot | null =>
    (activePage?.slots ?? []).find(
      (s) => s.row === row && s.col === col,
    ) ?? null;

  if (presetsQuery.isLoading) {
    return <div className="display-status">Загрузка пресетов…</div>;
  }
  if (presetsQuery.error) {
    return (
      <div className="display-status">
        Ошибка загрузки пресетов. Проверьте доступ к серверу.
      </div>
    );
  }
  if (!presetsQuery.data || presetsQuery.data.length === 0) {
    return <div className="display-status">Нет доступных пресетов</div>;
  }

  const cols = preset?.grid.cols ?? 1;
  const rows = preset?.grid.rows ?? 1;

  return (
    <div className="display-root" onMouseMove={showControls}>
      {hasFreeform ? (
        <div className="display-stage" ref={fit.ref}>
          <div
            className="display-canvas"
            style={{
              width: fit.size.width > 0 ? fit.size.width : undefined,
              height: fit.size.height > 0 ? fit.size.height : undefined,
            }}
          >
            {freeformSlots.map((slot, index) => (
              <div
                key={slot.id ?? index}
                className="display-element"
                style={{
                  left: `${slot.x ?? 0}%`,
                  top: `${slot.y ?? 0}%`,
                  width: `${slot.width ?? 100}%`,
                  height: `${slot.height ?? 100}%`,
                  zIndex: slot.z_index ?? 0,
                }}
              >
                {renderSlotContent(slot)}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div
          className="display-grid"
          style={{
            gridTemplateColumns: `repeat(${cols}, 1fr)`,
            gridTemplateRows: `repeat(${rows}, 1fr)`,
          }}
        >
          {Array.from({ length: cols * rows }, (_, i) => {
            const row = Math.floor(i / cols);
            const col = i % cols;
            const slot = slotAt(row, col);
            return (
              <div className="display-cell" key={`${row}-${col}`}>
                {slot ? (
                  renderSlotContent(slot)
                ) : (
                  <div className="display-slot-empty" />
                )}
              </div>
            );
          })}
        </div>
      )}

      <div
        className={
          controlsVisible
            ? 'display-controls'
            : 'display-controls display-controls-hidden'
        }
      >
        <Space size="small">
          <Select
            size="small"
            style={{ minWidth: 200 }}
            value={selectedId ?? undefined}
            options={presetsQuery.data.map((p) => ({
              value: p.id,
              label: p.name,
            }))}
            onChange={(id) => {
              // Ручной выбор пресета — стек навигации сбрасываем.
              setNavStack([]);
              setSelectedId(id);
            }}
          />
          <Tooltip title="Назад (предыдущий экран)">
            <Button
              size="small"
              icon={<UndoOutlined />}
              disabled={navStack.length === 0}
              onClick={handleBack}
            />
          </Tooltip>
          <Tooltip
            title={isFullscreen ? 'Не во весь экран' : 'Во весь экран'}
          >
            <Button
              size="small"
              icon={
                isFullscreen ? (
                  <FullscreenExitOutlined />
                ) : (
                  <FullscreenOutlined />
                )
              }
              onClick={toggleFullscreen}
            />
          </Tooltip>
          {user?.role === 'admin' && (
            <Tooltip title="Вернуться в админку">
              <Button
                size="small"
                icon={<ArrowLeftOutlined />}
                onClick={() => navigate('/kiosks')}
              >
                Админка
              </Button>
            </Tooltip>
          )}
          <Tooltip title="Выйти из вьюера">
            <Button size="small" icon={<LogoutOutlined />} onClick={handleLogout} />
          </Tooltip>
        </Space>
        <Typography.Text className="display-meta" type="secondary">
          {preset ? `${preset.name} · ${preset.orientation === 'landscape' ? 'ландшафт' : 'портрет'}` : '—'}
          {user ? ` · ${user.username}` : ''}
        </Typography.Text>
      </div>
    </div>
  );
}

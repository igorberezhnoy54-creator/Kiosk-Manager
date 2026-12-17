import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Button,
  DatePicker,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import type { Dayjs } from 'dayjs';
import { api } from '../api/client';
import type { Kiosk, KioskEvent } from '../types';
import { formatDateTime } from '../utils/format';

const EVENT_TYPES = ['heartbeat', 'activate', 'error', 'preset_loaded'];
const LIMITS = [50, 100, 200, 500];

export default function LogsPage() {
  const [kioskId, setKioskId] = useState<string | undefined>(undefined);
  const [eventType, setEventType] = useState<string | undefined>(undefined);
  const [range, setRange] = useState<[Dayjs, Dayjs] | null>(null);
  const [limit, setLimit] = useState<number>(100);

  const kiosksQuery = useQuery({
    queryKey: ['kiosks', 'all'],
    queryFn: async () => (await api.get<Kiosk[]>('/kiosks')).data,
  });

  const fromIso = range?.[0]?.toISOString();
  const toIso = range?.[1]?.toISOString();

  const eventsQuery = useQuery({
    queryKey: ['events', kioskId, eventType, fromIso, toIso, limit],
    queryFn: async () => {
      const { data } = await api.get<KioskEvent[]>('/events', {
        params: {
          kiosk_id: kioskId,
          event_type: eventType,
          from: fromIso,
          to: toIso,
          limit,
        },
      });
      return data;
    },
  });

  const kioskName = (id: string): string =>
    kiosksQuery.data?.find((k) => k.id === id)?.name ?? id.slice(0, 8);

  const columns: ColumnsType<KioskEvent> = [
    {
      title: 'Время',
      dataIndex: 'created_at',
      key: 'created_at',
      render: (value: string) => formatDateTime(value),
    },
    {
      title: 'Киоск',
      dataIndex: 'kiosk_id',
      key: 'kiosk_id',
      render: (id: string) => kioskName(id),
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

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Typography.Title level={4} style={{ margin: 0 }}>
        Журнал событий
      </Typography.Title>
      <Space wrap>
        <Select
          allowClear
          placeholder="Киоск"
          style={{ width: 220 }}
          value={kioskId}
          options={(kiosksQuery.data ?? []).map((k) => ({
            value: k.id,
            label: k.name,
          }))}
          onChange={(value?: string) => setKioskId(value)}
        />
        <Select
          allowClear
          placeholder="Тип события"
          style={{ width: 180 }}
          value={eventType}
          options={EVENT_TYPES.map((t) => ({ value: t, label: t }))}
          onChange={(value?: string) => setEventType(value)}
        />
        <DatePicker.RangePicker
          value={range}
          onChange={(dates) => {
            if (dates && dates[0] && dates[1]) {
              setRange([dates[0], dates[1]]);
            } else {
              setRange(null);
            }
          }}
        />
        <Select
          style={{ width: 130 }}
          value={limit}
          options={LIMITS.map((l) => ({ value: l, label: `Лимит ${l}` }))}
          onChange={(value: number) => setLimit(value)}
        />
        <Button
          icon={<ReloadOutlined />}
          onClick={() => {
            void eventsQuery.refetch();
          }}
        >
          Обновить
        </Button>
      </Space>
      <Table<KioskEvent>
        rowKey="id"
        columns={columns}
        dataSource={eventsQuery.data ?? []}
        loading={eventsQuery.isFetching}
        pagination={{ pageSize: 20, showSizeChanger: false }}
        expandable={{
          expandedRowRender: (record: KioskEvent) => (
            <pre className="event-payload">
              {JSON.stringify(record.payload, null, 2)}
            </pre>
          ),
        }}
      />
    </Space>
  );
}
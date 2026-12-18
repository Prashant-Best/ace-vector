import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Avatar, Badge, Card, Empty, Input, PageHeader, Skeleton, STATUS_COLOR, STATUS_LABEL, Table, Td, cx } from '../../components/ui';
import { api, fmtTime, todayKey } from '../../lib/api';

interface Day { date: string; total: number; counts: Record<string, number>; rows: { personId: string; name: string; designation?: string; status: string; checkIn?: string; checkOut?: string }[] }

export default function AttendanceDay({ scope }: { scope?: 'team' }) {
  const [date, setDate] = useState(todayKey());
  const [filter, setFilter] = useState<string>('');
  const q = useQuery({ queryKey: ['attendance-day', date, scope], queryFn: () => api.get<Day>(`/attendance/day?date=${date}${scope ? '&scope=team' : ''}`), refetchInterval: 30_000 });
  const rows = q.data?.rows.filter((r) => !filter || r.status === filter) ?? [];
  const order = ['present', 'late', 'half_day', 'on_leave', 'absent', 'not_in'];

  return (
    <div>
      <PageHeader title={scope ? 'My team today' : 'Attendance'} subtitle={scope ? 'Who is in, late or on leave in your team.' : 'Who is in today across the company.'} actions={<Input type="date" value={date} max={todayKey()} onChange={(e) => setDate(e.target.value)} className="w-44" aria-label="Date" />} />
      <div className="mb-4 flex flex-wrap gap-2">
        <button onClick={() => setFilter('')} className={cx('rounded-full border px-3 py-1 text-[13px]', !filter ? 'border-primary bg-primary text-on-primary' : 'border-zinc-200 bg-surface text-zinc-700')}>
          All <span className="tabular opacity-70">{q.data?.total ?? ''}</span>
        </button>
        {order.map((s) => (
          <button key={s} onClick={() => setFilter(s)} className={cx('rounded-full border px-3 py-1 text-[13px]', filter === s ? 'border-primary bg-primary text-on-primary' : 'border-zinc-200 bg-surface text-zinc-700')}>
            {STATUS_LABEL[s]} <span className="tabular opacity-70">{q.data?.counts[s] ?? 0}</span>
          </button>
        ))}
      </div>
      <Card pad={false}>
        {q.isLoading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : !rows.length ? (
          <Empty title="No one here" />
        ) : (
          <Table head={['Name', 'Status', 'Checked in', 'Checked out']}>
            {rows.slice(0, 200).map((r) => (
              <tr key={r.personId}>
                <Td>
                  <div className="flex items-center gap-3">
                    <Avatar name={r.name} size={28} />
                    <div>
                      <div className="font-medium">{r.name}</div>
                      <div className="text-xs text-zinc-500">{r.designation}</div>
                    </div>
                  </div>
                </Td>
                <Td>
                  <Badge color={STATUS_COLOR[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                </Td>
                <Td className="tabular text-zinc-600">{fmtTime(r.checkIn)}</Td>
                <Td className="tabular text-zinc-600">{fmtTime(r.checkOut)}</Td>
              </tr>
            ))}
          </Table>
        )}
        {rows.length > 200 && <div className="border-t border-zinc-100 px-5 py-3 text-xs text-zinc-500">Showing 200 of {rows.length}. Filter by status to narrow down.</div>}
      </Card>
    </div>
  );
}

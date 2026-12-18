import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Card, Input, PageHeader, STATUS_LABEL, cx } from '../../components/ui';
import { api, fmtTime } from '../../lib/api';
import { monthKey } from '../shared/Costs';
import { CheckInCard } from './EmployeeHome';

const CELL: Record<string, string> = {
  present: 'bg-emerald-100 text-emerald-900',
  late: 'bg-amber-100 text-amber-900',
  half_day: 'bg-amber-50 text-amber-800',
  on_leave: 'bg-brand-100 text-brand-700',
  absent: 'bg-red-100 text-red-800',
  holiday: 'bg-violet-100 text-violet-800',
};

export default function MyAttendance() {
  const [month, setMonth] = useState(monthKey());
  const q = useQuery({ queryKey: ['attendance-me', month], queryFn: () => api.get<{ records: { date: string; status: string; checkIn?: string; checkOut?: string }[]; summary: Record<string, number> }>(`/attendance/me?month=${month}`) });
  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const daysIn = new Date(y, m, 0).getDate();
  const lead = (first.getDay() + 6) % 7; // Monday first
  const byDate = new Map(q.data?.records.map((r) => [r.date, r]));

  return (
    <div>
      <PageHeader title="Attendance" actions={<Input type="month" value={month} max={monthKey()} onChange={(e) => setMonth(e.target.value)} className="w-44" aria-label="Month" />} />
      <div className="space-y-5">
        {month === monthKey() && <CheckInCard />}
        <Card>
          <div className="mb-4 flex flex-wrap gap-4 text-sm">
            {Object.entries(q.data?.summary ?? {}).map(([k, v]) => (
              <span key={k} className="inline-flex items-center gap-2">
                <span className={cx('h-3 w-3 rounded', CELL[k])} aria-hidden /> {STATUS_LABEL[k]} <span className="tabular font-semibold">{v}</span>
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5 text-center text-xs">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <div key={d} className="py-1 font-medium text-zinc-500">
                {d}
              </div>
            ))}
            {Array.from({ length: lead }, (_, i) => (
              <div key={'l' + i} />
            ))}
            {Array.from({ length: daysIn }, (_, i) => {
              const day = `${month}-${String(i + 1).padStart(2, '0')}`;
              const r = byDate.get(day);
              const weekend = [0, 6].includes(new Date(y, m - 1, i + 1).getDay());
              return (
                <div
                  key={day}
                  className={cx('flex aspect-[4/3] flex-col items-center justify-center rounded-lg', r ? CELL[r.status] : weekend ? 'bg-zinc-50 text-zinc-300' : 'bg-surface text-zinc-400 ring-1 ring-zinc-100')}
                  title={r ? `${STATUS_LABEL[r.status]}${r.checkIn ? ` · ${fmtTime(r.checkIn)}–${fmtTime(r.checkOut)}` : ''}` : undefined}
                >
                  <span className="tabular text-sm font-medium">{i + 1}</span>
                  {r?.checkIn && <span className="tabular hidden text-[10px] opacity-75 sm:block">{fmtTime(r.checkIn)}</span>}
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, PageHeader, Progress, Select, STATUS_COLOR, STATUS_LABEL, Table, Td, Textarea } from '../../components/ui';
import { api, fmtDate, todayKey } from '../../lib/api';

export interface Balance { typeId: string; name: string; code: string; color?: string; allowed: number | null; used: number; pending: number }

export function useBalances() {
  return useQuery({ queryKey: ['balances'], queryFn: () => api.get<{ balances: Balance[] }>('/leave/balances/me') });
}

function workingDays(from: string, to: string) {
  if (!from || !to || to < from) return 0;
  let n = 0;
  for (let d = new Date(from + 'T00:00:00'); d <= new Date(to + 'T00:00:00'); d.setDate(d.getDate() + 1)) if (d.getDay() % 6) n++;
  return n;
}

export default function Leave() {
  const qc = useQueryClient();
  const bal = useBalances();
  const mine = useQuery({ queryKey: ['leave-mine'], queryFn: () => api.get<{ items: { _id: string; typeId: { name: string }; from: string; to: string; days: number; status: string; reason?: string; note?: string }[] }>('/leave/requests/mine') });
  const [f, setF] = useState({ typeId: '', from: todayKey(), to: todayKey(), reason: '' });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['balances'] });
    qc.invalidateQueries({ queryKey: ['leave-mine'] });
  };
  const apply = useMutation({ mutationFn: () => api.post('/leave/requests', { ...f, reason: f.reason || undefined }), onSuccess: () => (setF({ ...f, reason: '' }), refresh()) });
  const cancel = useMutation({ mutationFn: (id: string) => api.post(`/leave/requests/${id}/cancel`), onSuccess: refresh });
  const days = workingDays(f.from, f.to);
  const sel = bal.data?.balances.find((b) => b.typeId === f.typeId);
  const left = sel && sel.allowed != null ? sel.allowed - sel.used - sel.pending : null;

  return (
    <div>
      <PageHeader title="Leave" subtitle="Your manager is told straight away. If they don't answer in 48 hours, HR is asked to step in." />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            {bal.data?.balances.filter((b) => b.allowed != null).map((b) => (
              <Card key={b.code}>
                <div className="text-[13px] text-zinc-500">{b.name}</div>
                <div className="tabular mt-1 text-2xl font-semibold">
                  {b.allowed! - b.used - b.pending}
                  <span className="ml-1 text-sm font-normal text-zinc-500">of {b.allowed} left</span>
                </div>
                <Progress value={((b.used + b.pending) / b.allowed!) * 100} className="mt-3" />
                <div className="mt-2 text-xs text-zinc-500">
                  {b.used} used{b.pending ? ` · ${b.pending} waiting` : ''}
                </div>
              </Card>
            ))}
          </div>
          <Card title="My requests" pad={false}>
            {!mine.data?.items.length ? (
              <Empty title="No leave requests yet" />
            ) : (
              <Table head={['Type', 'Dates', 'Days', 'Status', '']}>
                {mine.data.items.map((l) => (
                  <tr key={l._id}>
                    <Td className="font-medium">{l.typeId?.name}</Td>
                    <Td className="tabular text-zinc-600">
                      {fmtDate(l.from)}
                      {l.to !== l.from && ` – ${fmtDate(l.to)}`}
                    </Td>
                    <Td className="tabular">{l.days}</Td>
                    <Td>
                      <Badge color={STATUS_COLOR[l.status]}>{STATUS_LABEL[l.status]}</Badge>
                      {l.note && <div className="mt-1 text-xs text-zinc-500">{l.note}</div>}
                    </Td>
                    <Td>
                      {l.status === 'pending' && (
                        <Button size="sm" variant="ghost" onClick={() => cancel.mutate(l._id)}>
                          Cancel
                        </Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
        <Card title="Apply for leave" className="h-fit">
          <form
            className="space-y-4"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              apply.mutate();
            }}
          >
            <Field label="Type">
              <Select required value={f.typeId} onChange={(e) => setF({ ...f, typeId: e.target.value })}>
                <option value="">Choose…</option>
                {bal.data?.balances.map((b) => (
                  <option key={b.typeId} value={b.typeId}>
                    {b.name}
                    {b.allowed != null ? ` (${b.allowed - b.used - b.pending} left)` : ''}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="From">
                <Input type="date" required value={f.from} onChange={(e) => setF({ ...f, from: e.target.value, to: e.target.value > f.to ? e.target.value : f.to })} />
              </Field>
              <Field label="To">
                <Input type="date" required min={f.from} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
              </Field>
            </div>
            <div className="rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-600">
              <span className="tabular font-medium text-ink">{days}</span> working day{days === 1 ? '' : 's'} (weekends don't count)
              {left != null && days > left && <div className="mt-1 text-xs text-red-600">You only have {left} left.</div>}
            </div>
            <Field label="Reason (optional)">
              <Textarea rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
            </Field>
            <ErrorNote error={apply.error} />
            {apply.isSuccess && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Sent to your manager.</div>}
            <Button className="w-full" disabled={apply.isPending || !days}>
              Send request
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

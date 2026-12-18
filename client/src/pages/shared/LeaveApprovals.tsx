import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCheck, X } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Badge, Button, Card, Empty, ErrorNote, PageHeader, Skeleton, STATUS_COLOR, STATUS_LABEL } from '../../components/ui';
import { ago, api, fmtDate } from '../../lib/api';

interface LeaveItem { _id: string; personId: { _id: string; name: string; designation?: string }; typeId: { name: string; code: string; color?: string }; from: string; to: string; days: number; reason?: string; status: string; escalatedToHr?: boolean; createdAt: string; note?: string }

export default function LeaveApprovals({ scope }: { scope?: 'team' }) {
  const [tab, setTab] = useState<'pending' | 'decided'>('pending');
  const qc = useQueryClient();
  const params = new URLSearchParams({ status: tab, ...(scope && { scope }) });
  const q = useQuery({ queryKey: ['approvals', params.toString()], queryFn: () => api.get<{ items: LeaveItem[] }>(`/leave/approvals?${params}`) });
  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) => api.post(`/leave/requests/${id}/decide`, { decision }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['approvals'] });
      qc.invalidateQueries({ queryKey: ['home'] });
    },
  });

  return (
    <div>
      <PageHeader title={scope ? 'Approvals' : 'Leave requests'} subtitle={scope ? 'Leave requests from your team.' : 'All leave requests in the company. Requests a manager has not answered in 48 hours are flagged.'} />
      <div className="mb-4 inline-flex rounded-lg border border-zinc-200 bg-surface p-0.5 text-sm">
        {(['pending', 'decided'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-md px-3 py-1.5 ${tab === t ? 'bg-primary text-on-primary font-medium' : 'text-zinc-600 hover:text-ink'}`}>
            {t === 'pending' ? 'Waiting' : 'Decided'}
          </button>
        ))}
      </div>
      <ErrorNote error={decide.error} />
      <Card pad={false}>
        {q.isLoading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : !q.data?.items.length ? (
          <Empty title={tab === 'pending' ? 'Nothing waiting' : 'No decisions yet'} icon={<CheckCheck size={28} />}>
            {tab === 'pending' ? 'New requests show up here and in your notifications.' : ''}
          </Empty>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {q.data.items.map((l) => (
              <li key={l._id} className="flex flex-wrap items-center gap-4 px-5 py-4">
                <Avatar name={l.personId.name} size={36} />
                <div className="min-w-48 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{l.personId.name}</span>
                    <Badge color="blue">{l.typeId.name}</Badge>
                    {l.escalatedToHr && <Badge color="red">Escalated to HR</Badge>}
                  </div>
                  <div className="mt-0.5 text-sm text-zinc-600">
                    <span className="tabular">
                      {fmtDate(l.from)}
                      {l.to !== l.from && ` – ${fmtDate(l.to)}`} · {l.days} day{l.days > 1 ? 's' : ''}
                    </span>
                    {l.reason && <span className="text-zinc-500"> · “{l.reason}”</span>}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-400">Asked {ago(l.createdAt)}</div>
                </div>
                {l.status === 'pending' ? (
                  <div className="flex gap-2">
                    <Button variant="secondary" size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: l._id, decision: 'rejected' })}>
                      <X size={15} /> Decline
                    </Button>
                    <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: l._id, decision: 'approved' })}>
                      <Check size={15} /> Approve
                    </Button>
                  </div>
                ) : (
                  <Badge color={STATUS_COLOR[l.status]}>{STATUS_LABEL[l.status]}</Badge>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

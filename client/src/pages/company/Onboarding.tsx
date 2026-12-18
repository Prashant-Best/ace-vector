import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Circle, FileText, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Badge, Button, Card, Empty, ErrorNote, PageHeader, Progress, Skeleton, cx } from '../../components/ui';
import { api, fmtDate, todayKey } from '../../lib/api';
import { useSession } from '../../lib/auth';

export interface Task { key: string; title: string; owner: 'joiner' | 'hr' | 'it' | 'manager'; dueDate: string; status: 'todo' | 'done'; doneByName?: string; fileName?: string }
export interface Plan { _id: string; personId: { _id: string; name: string; email?: string; designation?: string }; joiningDate: string; status: string; tasks: Task[] }

export const OWNER_LABEL = { joiner: 'New joiner', hr: 'HR', it: 'IT', manager: 'Manager' } as const;

export function daysUntil(day: string) {
  return Math.round((new Date(day + 'T00:00:00').getTime() - new Date(todayKey() + 'T00:00:00').getTime()) / 86400000);
}

/** Onboarding board. HR sees everything and can activate; IT sees their tasks; managers use it for their joiners. */
export default function Onboarding({ itView, managerView }: { itView?: boolean; managerView?: boolean }) {
  const { data: s } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['onboarding', managerView], queryFn: () => api.get<{ plans: Plan[] }>(managerView ? '/onboarding/my-joiners' : '/onboarding'), refetchInterval: 10_000 });
  const toggle = useMutation({
    mutationFn: ({ plan, key }: { plan: string; key: string }) => api.post(`/onboarding/${plan}/tasks/${key}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['onboarding'] }),
  });
  const [err, setErr] = useState<unknown>(null);
  const activate = useMutation({
    mutationFn: ({ plan, force }: { plan: string; force?: boolean }) => api.post(`/onboarding/${plan}/activate`, { force }),
    onSuccess: () => {
      setErr(null);
      qc.invalidateQueries({ queryKey: ['onboarding'] });
      qc.invalidateQueries({ queryKey: ['home'] });
    },
    onError: setErr,
  });
  const isHr = s?.role === 'company_admin' || s?.role === 'hr';
  const mine = (t: Task) => (t.owner === 'hr' && isHr) || (t.owner === 'it' && (isHr || s?.role === 'it')) || (t.owner === 'manager' && (isHr || managerView));

  if (managerView && !q.data?.plans.length) return null;
  return (
    <div>
      {!managerView && <PageHeader title={itView ? 'Joiner setup' : 'Onboarding'} subtitle={itView ? 'Laptops and accounts to prepare before each joiner arrives.' : 'Plans are created automatically when an offer is accepted. Each team ticks off its own tasks.'} />}
      {managerView && <h2 className="mb-3 text-sm font-semibold">Joining your team</h2>}
      <ErrorNote error={err} />
      {q.isLoading ? (
        <Skeleton className="h-48" />
      ) : !q.data?.plans.length ? (
        <Card>
          <Empty title="No one is joining right now" icon={<UserPlus size={28} />}>
            When a candidate accepts an offer, their joining plan shows up here on its own.
          </Empty>
        </Card>
      ) : (
        <div className="space-y-4">
          {q.data.plans.map((p) => {
            const done = p.tasks.filter((t) => t.status === 'done').length;
            const d = daysUntil(p.joiningDate);
            const tasks = itView ? p.tasks.filter((t) => t.owner === 'it') : managerView ? p.tasks.filter((t) => t.owner === 'manager') : p.tasks;
            return (
              <Card key={p._id} pad={false}>
                <div className="flex flex-wrap items-center gap-4 border-b border-zinc-100 px-5 py-4">
                  <Avatar name={p.personId.name} size={40} />
                  <div className="min-w-48 flex-1">
                    <div className="font-semibold">{p.personId.name}</div>
                    <div className="text-sm text-zinc-500">
                      {p.personId.designation} · joins {fmtDate(p.joiningDate)}
                    </div>
                  </div>
                  <Badge color={d <= 3 ? 'amber' : 'blue'}>{d > 0 ? `in ${d} days` : d === 0 ? 'today' : `${-d} days ago`}</Badge>
                  <div className="w-40">
                    <div className="mb-1 text-right text-xs text-zinc-500 tabular">
                      {done}/{p.tasks.length} done
                    </div>
                    <Progress value={(done / p.tasks.length) * 100} />
                  </div>
                  {isHr && !itView && !managerView && (
                    <Button size="sm" variant={done === p.tasks.length ? 'primary' : 'secondary'} onClick={() => activate.mutate({ plan: p._id, force: done !== p.tasks.length && confirm('Some tasks are still open. Activate as an employee anyway?') ? true : undefined })}>
                      Activate employee
                    </Button>
                  )}
                </div>
                <ul className="grid gap-x-6 px-5 py-3 sm:grid-cols-2">
                  {tasks.map((t) => {
                    const canTick = mine(t);
                    const late = t.status !== 'done' && t.dueDate < todayKey();
                    return (
                      <li key={t.key} className="flex items-start gap-3 py-2">
                        <button
                          disabled={!canTick || toggle.isPending}
                          onClick={() => toggle.mutate({ plan: p._id, key: t.key })}
                          className={cx('mt-0.5 shrink-0', canTick ? 'text-zinc-400 hover:text-emerald-600' : 'text-zinc-300')}
                          aria-label={t.status === 'done' ? `Mark "${t.title}" not done` : `Mark "${t.title}" done`}
                        >
                          {t.status === 'done' ? <CheckCircle2 size={19} className="text-emerald-600" /> : <Circle size={19} />}
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className={cx('text-sm', t.status === 'done' && 'text-zinc-400 line-through')}>{t.title}</div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                            <span>{OWNER_LABEL[t.owner]}</span>
                            <span>·</span>
                            <span className={late ? 'font-medium text-red-600' : ''}>due {fmtDate(t.dueDate)}</span>
                            {t.fileName && (
                              <span className="inline-flex items-center gap-1">
                                · <FileText size={11} /> {t.fileName}
                              </span>
                            )}
                            {t.doneByName && t.status === 'done' && <span>· by {t.doneByName}</span>}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

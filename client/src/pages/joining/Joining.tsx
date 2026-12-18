import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, CheckCircle2, Circle, Mail, Upload } from 'lucide-react';
import { useRef } from 'react';
import { Avatar, Badge, Card, ErrorNote, PageHeader, Progress, Skeleton, cx } from '../../components/ui';
import { api, fmtDate, todayKey } from '../../lib/api';
import { OWNER_LABEL, daysUntil, type Plan } from '../company/Onboarding';

export default function Joining() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['joining-me'],
    queryFn: () => api.get<{ plan: Plan | null; person: { name: string; designation?: string; joiningDate?: string }; manager?: { name: string; designation?: string; email?: string }; department?: { name: string } }>('/joining/me'),
    refetchInterval: 10_000,
  });
  const done = useMutation({
    mutationFn: ({ key, fileName }: { key: string; fileName?: string }) => api.post(`/joining/tasks/${key}`, { fileName }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['joining-me'] }),
  });
  const files = useRef<Record<string, HTMLInputElement | null>>({});

  if (q.isLoading) return <Skeleton className="h-96" />;
  const d = q.data;
  if (!d?.plan)
    return (
      <Card>
        <p className="text-sm text-zinc-600">Your joining plan is being prepared. Check back in a minute.</p>
      </Card>
    );
  const plan = d.plan;
  const doneCount = plan.tasks.filter((t) => t.status === 'done').length;
  const mine = plan.tasks.filter((t) => t.owner === 'joiner');
  const theirs = plan.tasks.filter((t) => t.owner !== 'joiner');
  const days = daysUntil(plan.joiningDate);

  return (
    <div>
      <PageHeader title={`Welcome, ${d.person.name.split(' ')[0]}`} subtitle={`${d.person.designation ?? ''}${d.department ? ` · ${d.department.name}` : ''}`} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-5">
          <Card>
            <div className="flex flex-wrap items-center gap-5">
              <div className="grid h-16 w-16 place-items-center rounded-2xl bg-primary text-on-primary">
                <div className="text-center">
                  <div className="tabular text-2xl leading-none font-semibold">{Math.max(days, 0)}</div>
                  <div className="text-[10px] text-zinc-400">days</div>
                </div>
              </div>
              <div className="flex-1">
                <div className="font-semibold">{days > 0 ? `You join on ${fmtDate(plan.joiningDate)}` : days === 0 ? 'Today is your first day!' : `You joined on ${fmtDate(plan.joiningDate)}`}</div>
                <div className="mt-2 flex items-center gap-3">
                  <Progress value={(doneCount / plan.tasks.length) * 100} className="max-w-64" />
                  <span className="tabular text-xs text-zinc-500">
                    {doneCount} of {plan.tasks.length} ready
                  </span>
                </div>
              </div>
            </div>
          </Card>
          <Card title="Your to-dos" pad={false}>
            <ErrorNote error={done.error} />
            <ul className="divide-y divide-zinc-100">
              {mine.map((t) => {
                const needsFile = ['id_proof', 'education', 'bank'].includes(t.key);
                return (
                  <li key={t.key} className="flex items-center gap-3 px-5 py-4">
                    {t.status === 'done' ? <CheckCircle2 size={20} className="shrink-0 text-emerald-600" /> : <Circle size={20} className="shrink-0 text-zinc-300" />}
                    <div className="flex-1">
                      <div className={cx('text-sm font-medium', t.status === 'done' && 'text-zinc-400')}>{t.title}</div>
                      <div className={cx('text-xs', t.status !== 'done' && t.dueDate < todayKey() ? 'text-red-600' : 'text-zinc-500')}>{t.status === 'done' ? (t.fileName ? `Uploaded ${t.fileName}` : 'Done') : `Due ${fmtDate(t.dueDate)}`}</div>
                    </div>
                    {t.status !== 'done' &&
                      (needsFile ? (
                        <>
                          <input
                            type="file"
                            className="hidden"
                            accept=".pdf,.jpg,.jpeg,.png"
                            ref={(el) => {
                              files.current[t.key] = el;
                            }}
                            // Demo: only the file name is recorded. Real storage comes with the documents module.
                            onChange={(e) => e.target.files?.[0] && done.mutate({ key: t.key, fileName: e.target.files[0].name })}
                          />
                          <button onClick={() => files.current[t.key]?.click()} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-surface px-3 py-1.5 text-[13px] font-medium hover:bg-zinc-50">
                            <Upload size={14} /> Upload
                          </button>
                        </>
                      ) : (
                        <button onClick={() => done.mutate({ key: t.key })} className="rounded-lg border border-zinc-200 bg-surface px-3 py-1.5 text-[13px] font-medium hover:bg-zinc-50">
                          Mark done
                        </button>
                      ))}
                  </li>
                );
              })}
            </ul>
          </Card>
          <Card title="What the company is preparing for you">
            <ul className="space-y-3">
              {theirs.map((t) => (
                <li key={t.key} className="flex items-center gap-3 text-sm">
                  {t.status === 'done' ? <CheckCircle2 size={18} className="shrink-0 text-emerald-600" /> : <Circle size={18} className="shrink-0 text-zinc-300" />}
                  <span className={cx('flex-1', t.status === 'done' && 'text-zinc-500')}>{t.title}</span>
                  <Badge>{OWNER_LABEL[t.owner]}</Badge>
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <div className="space-y-5">
          {d.manager && (
            <Card title="Your manager">
              <div className="flex items-center gap-3">
                <Avatar name={d.manager.name} size={42} />
                <div>
                  <div className="font-medium">{d.manager.name}</div>
                  <div className="text-xs text-zinc-500">{d.manager.designation}</div>
                </div>
              </div>
              {d.manager.email && (
                <a href={`mailto:${d.manager.email}`} className="mt-3 inline-flex items-center gap-1.5 text-sm text-brand-600 hover:underline">
                  <Mail size={14} /> {d.manager.email}
                </a>
              )}
            </Card>
          )}
          <Card title="Day one">
            <ul className="space-y-2 text-sm text-zinc-600">
              <li className="flex gap-2">
                <CalendarDays size={15} className="mt-0.5 shrink-0 text-zinc-400" /> Arrive by 9:30 at reception.
              </li>
              <li className="flex gap-2">
                <CalendarDays size={15} className="mt-0.5 shrink-0 text-zinc-400" /> Bring your original ID for verification.
              </li>
              <li className="flex gap-2">
                <CalendarDays size={15} className="mt-0.5 shrink-0 text-zinc-400" /> Your laptop and accounts will be ready.
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

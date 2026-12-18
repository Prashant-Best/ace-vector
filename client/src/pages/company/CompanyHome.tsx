import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Workflow } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Card, PageHeader, Skeleton, Stat } from '../../components/ui';
import { ago, api } from '../../lib/api';
import { can, useSession } from '../../lib/auth';
import Onboarding from './Onboarding';

interface Home { stats: { employees: number; joiners: number; openJobs: number; candidates: number; pendingLeave: number; presentToday: number; onLeaveToday: number; activePlans: number; automationRuns30d: number; hoursSaved30d: number } }

export default function CompanyHome() {
  const { data: s } = useSession();
  const home = useQuery({ queryKey: ['home'], queryFn: () => api.get<Home>('/home'), refetchInterval: 20_000 });
  const autos = useQuery({ queryKey: ['automations'], queryFn: () => api.get<{ recent: { _id: string; name: string; status: string; at: string; steps: { action: string; result: string }[] }[] }>('/automations'), enabled: can.hr(s?.role ?? null) });
  const st = home.data?.stats;
  if (s?.role === 'it') return <Onboarding itView />;

  return (
    <div>
      <PageHeader title={`Good ${greeting()}, ${s?.user?.name.split(' ')[0]}`} subtitle="Here is what is happening across the company today." />
      {!st ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Employees" value={st.employees} hint={`${st.joiners} joining soon`} />
          <Stat label="In today" value={st.presentToday} hint={`${Math.round((st.presentToday / Math.max(st.employees, 1)) * 100)}% checked in · ${st.onLeaveToday} on leave`} />
          <Stat label="Leave waiting" value={st.pendingLeave} tone={st.pendingLeave > 10 ? 'warn' : undefined} hint={<Link className="text-brand-600 hover:underline" to="/company/leave">Review</Link>} />
          <Stat label="Hours saved by automations" value={st.hoursSaved30d} tone="good" hint={`${st.automationRuns30d} runs in the last 30 days`} />
          <Stat label="Open jobs" value={st.openJobs} hint={`${st.candidates} candidates in progress`} />
          <Stat label="Joiners being onboarded" value={st.activePlans} hint={<Link className="text-brand-600 hover:underline" to="/company/onboarding">See plans</Link>} />
        </div>
      )}

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card title="What the automations did recently" action={<Link to="/company/automations" className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline">All automations <ArrowRight size={14} /></Link>} pad={false}>
          <ul className="divide-y divide-zinc-100">
            {autos.data?.recent.slice(0, 7).map((r) => (
              <li key={r._id} className="flex items-start gap-3 px-5 py-3">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600">
                  <Workflow size={14} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{r.name}</div>
                  <div className="truncate text-xs text-zinc-500">{r.steps.map((x) => `${x.action}: ${x.result}`).join(' → ')}</div>
                </div>
                <div className="text-right">
                  <Badge color={r.status === 'done' ? 'green' : r.status === 'failed' ? 'red' : 'gray'}>{r.status}</Badge>
                  <div className="mt-1 text-[11px] text-zinc-400">{ago(r.at)}</div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Try the full flow">
          <ol className="space-y-3 text-sm text-zinc-600">
            {[
              ['Hiring', 'Open Senior React Developer and look at how each candidate was scored.'],
              ['Candidate', 'Sign in as the candidate and accept the offer.'],
              ['Onboarding', 'Watch the joining plan appear by itself, with tasks for HR, IT and the manager.'],
              ['Employee', 'Activate the joiner. They get an employee code, leave balances and the employee portal.'],
              ['Costs', 'See what all of this costs per employee, including AI.'],
            ].map(([t, d], i) => (
              <li key={t} className="flex gap-3">
                <span className="tabular grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-on-primary">{i + 1}</span>
                <span>
                  <span className="font-medium text-ink">{t}.</span> {d}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      </div>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
}

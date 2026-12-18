import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, LogIn, LogOut } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge, Button, Card, ErrorNote, PageHeader, Progress, Stat, STATUS_COLOR, STATUS_LABEL } from '../../components/ui';
import { api, fmtTime } from '../../lib/api';
import { useSession } from '../../lib/auth';
import Onboarding from '../company/Onboarding';
import { useBalances } from './Leave';

interface AttMe { today: { status: string; checkIn?: string; checkOut?: string } | null; summary: Record<string, number> }

export function CheckInCard() {
  const qc = useQueryClient();
  const att = useQuery({ queryKey: ['attendance-me'], queryFn: () => api.get<AttMe>('/attendance/me') });
  const act = useMutation({
    mutationFn: (kind: 'in' | 'out') => api.post(`/attendance/check-${kind}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attendance-me'] }),
  });
  const t = att.data?.today;
  const now = new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex-1">
          <div className="text-[13px] text-zinc-500">Today</div>
          <div className="mt-0.5 flex items-center gap-2 text-lg font-semibold">
            {!t ? 'Not checked in' : t.checkOut ? `Done for the day` : `In since ${fmtTime(t.checkIn)}`}
            {t && <Badge color={STATUS_COLOR[t.status]}>{STATUS_LABEL[t.status]}</Badge>}
          </div>
          <div className="mt-0.5 text-xs text-zinc-500">{t?.checkOut ? `${fmtTime(t.checkIn)} – ${fmtTime(t.checkOut)}` : `Office starts 9:30. After 9:45 counts as late.`}</div>
        </div>
        {!t ? (
          <Button onClick={() => act.mutate('in')} disabled={act.isPending}>
            <LogIn size={16} /> Check in · {now}
          </Button>
        ) : !t.checkOut && t.status !== 'on_leave' ? (
          <Button variant="secondary" onClick={() => act.mutate('out')} disabled={act.isPending}>
            <LogOut size={16} /> Check out
          </Button>
        ) : null}
      </div>
      <ErrorNote error={act.error} />
    </Card>
  );
}

export default function EmployeeHome() {
  const { data: s } = useSession();
  const home = useQuery({ queryKey: ['home'], queryFn: () => api.get<{ team?: { size: number; pendingLeave: number; presentToday: number; onLeaveToday: number } }>('/home') });
  const bal = useBalances();
  const team = home.data?.team;
  return (
    <div>
      <PageHeader title={`Hi ${s?.user?.name.split(' ')[0]}`} subtitle={s?.organizations.find((o) => o.id === s.activeOrgId)?.name} />
      <div className="space-y-5">
        <CheckInCard />
        {team && (
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Waiting for your approval" value={team.pendingLeave} tone={team.pendingLeave ? 'warn' : undefined} hint={<Link to="/employee/approvals" className="text-brand-600 hover:underline">Review</Link>} />
            <Stat label="Team in today" value={`${team.presentToday} / ${team.size}`} hint={<Link to="/employee/team" className="text-brand-600 hover:underline">See who</Link>} />
            <Stat label="Team on leave" value={team.onLeaveToday} />
          </div>
        )}
        {s?.role === 'manager' && <Onboarding managerView />}
        <Card title="My leave" action={<Link to="/employee/leave" className="inline-flex items-center gap-1 text-sm text-brand-600 hover:underline">Apply <ArrowRight size={14} /></Link>}>
          <div className="grid gap-5 sm:grid-cols-3">
            {bal.data?.balances.filter((b) => b.allowed != null).map((b) => (
              <div key={b.code}>
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-zinc-600">{b.name}</span>
                  <span className="tabular text-sm">
                    <span className="text-lg font-semibold text-ink">{b.allowed! - b.used - b.pending}</span> <span className="text-zinc-500">of {b.allowed} left</span>
                  </span>
                </div>
                <Progress value={((b.used + b.pending) / b.allowed!) * 100} className="mt-2" />
              </div>
            ))}
          </div>
        </Card>
        <Card title="Have a question about a policy?">
          <p className="text-sm text-zinc-600">The HR assistant answers from the company's policies and your own leave balance.</p>
          <Link to="/employee/assistant">
            <Button variant="secondary" className="mt-3">
              Ask the HR assistant
            </Button>
          </Link>
        </Card>
      </div>
    </div>
  );
}

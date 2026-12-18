import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, CalendarDays, Clock, Laptop, IndianRupee, LifeBuoy, UserPlus, Zap } from 'lucide-react';
import { Badge, Card, Input, PageHeader, Skeleton, Stat, Switch, Table, Td } from '../../components/ui';
import { ago, api } from '../../lib/api';
import { can, useSession } from '../../lib/auth';

interface Auto { key: string; name: string; description: string; module: 'hiring' | 'onboarding' | 'leave' | 'assets' | 'helpdesk' | 'payroll'; trigger: string; minutesSaved: number; enabled: boolean; settings: Record<string, number>; runs30d: number; failed30d: number }
interface Run { _id: string; name: string; status: string; at: string; minutesSaved: number; steps: { action: string; result: string }[] }

const MODULE_ICON = { hiring: <Briefcase size={16} />, onboarding: <UserPlus size={16} />, leave: <CalendarDays size={16} />, assets: <Laptop size={16} />, helpdesk: <LifeBuoy size={16} />, payroll: <IndianRupee size={16} /> };
const TRIGGER: Record<string, string> = {
  'application.created': 'When someone applies',
  'application.stage_changed': 'When a candidate moves stage',
  'offer.accepted': 'When an offer is accepted',
  'joining.completed': 'When HR activates a joiner',
  'leave.requested': 'When leave is requested',
  'leave.approved': 'When leave is approved',
  schedule: 'Checks every minute',
};
const SETTING_LABEL: Record<string, string> = { notifyAbove: 'Tell recruiters when score is at least', afterHours: 'Escalate after (hours)', urgentHours: 'Reply deadline for urgent (hours)', highHours: 'Reply deadline for high (hours)', normalHours: 'Reply deadline for normal (hours)', lowHours: 'Reply deadline for low (hours)', afterDays: 'Close resolved tickets after (days)', afterNewDecisions: 'Retrain after this many new decisions', onDay: 'Prepare on this day of the month' };

export default function Automations() {
  const { data: s } = useSession();
  const editable = can.manageAutomations(s?.role ?? null);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['automations'], queryFn: () => api.get<{ hoursSaved30d: number; automations: Auto[]; recent: Run[] }>('/automations'), refetchInterval: 15_000 });
  const update = useMutation({
    mutationFn: ({ key, body }: { key: string; body: unknown }) => api.patch(`/automations/${key}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['automations'] }),
  });
  if (q.isLoading || !q.data) return <Skeleton className="h-96" />;
  const totalRuns = q.data.automations.reduce((a, x) => a + x.runs30d, 0);

  return (
    <div>
      <PageHeader title="Automations" subtitle={editable ? 'Switch each flow on or off and adjust its settings. Every run is recorded.' : 'Only company admins can change automations.'} />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Hours saved (30 days)" value={q.data.hoursSaved30d} tone="good" hint="Based on the manual minutes each run replaces" />
        <Stat label="Runs (30 days)" value={totalRuns} />
        <Stat label="Active automations" value={`${q.data.automations.filter((a) => a.enabled).length} of ${q.data.automations.length}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {q.data.automations.map((a) => (
          <Card key={a.key} className={a.enabled ? '' : 'opacity-70'}>
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-600">{MODULE_ICON[a.module]}</span>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="font-semibold">{a.name}</div>
                  <Switch checked={a.enabled} disabled={!editable || update.isPending} onChange={(v) => update.mutate({ key: a.key, body: { enabled: v } })} label={`${a.name} on or off`} />
                </div>
                <p className="mt-1 text-sm text-zinc-600">{a.description}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                  <Badge>
                    <Zap size={11} className="mr-1" />
                    {TRIGGER[a.trigger] ?? a.trigger}
                  </Badge>
                  <Badge color="green">
                    <Clock size={11} className="mr-1" />
                    saves ~{a.minutesSaved} min per run
                  </Badge>
                  <span className="tabular">{a.runs30d} runs</span>
                  {a.failed30d > 0 && <Badge color="red">{a.failed30d} failed</Badge>}
                </div>
                {Object.entries(a.settings).map(([k, v]) => (
                  <label key={k} className="mt-3 flex items-center gap-2 text-sm text-zinc-600">
                    {SETTING_LABEL[k] ?? k}
                    <Input
                      type="number"
                      defaultValue={v}
                      disabled={!editable}
                      className="h-8 w-20"
                      onBlur={(e) => Number(e.target.value) !== v && update.mutate({ key: a.key, body: { settings: { ...a.settings, [k]: Number(e.target.value) } } })}
                    />
                  </label>
                ))}
              </div>
            </div>
          </Card>
        ))}
      </div>
      <Card title="Run history" className="mt-6" pad={false}>
        <Table head={['Automation', 'What it did', 'Result', 'When']}>
          {q.data.recent.map((r) => (
            <tr key={r._id}>
              <Td className="font-medium whitespace-nowrap">{r.name}</Td>
              <Td className="text-xs text-zinc-600">{r.steps.map((x) => `${x.action}: ${x.result}`).join(' → ')}</Td>
              <Td>
                <Badge color={r.status === 'done' ? 'green' : r.status === 'failed' ? 'red' : 'gray'}>{r.status}</Badge>
              </Td>
              <Td className="text-xs whitespace-nowrap text-zinc-500">{ago(r.at)}</Td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}

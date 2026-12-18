import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, ErrorNote, Input, PageHeader, Select, Skeleton, Stat, Table, Td } from '../../components/ui';
import { api, inr, usd } from '../../lib/api';
import { DailyBars, OrgTable, PlanBadge, monthKey, type CostReport } from '../shared/Costs';

interface Org { _id: string; name: string; slug: string; plan: string; status: string; pricePerEmployeeInr: number; employees: number; accounts: number }

export function PlatformOrgs() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['platform-orgs'], queryFn: () => api.get<{ orgs: Org[] }>('/platform/orgs') });
  const upd = useMutation({ mutationFn: ({ id, body }: { id: string; body: unknown }) => api.patch(`/platform/orgs/${id}`, body), onSuccess: () => qc.invalidateQueries({ queryKey: ['platform-orgs'] }) });
  return (
    <div>
      <PageHeader title="Companies" subtitle="Every company on Ace Vector. Suspending a company signs its people out of it at once." />
      <ErrorNote error={upd.error} />
      <Card pad={false}>
        {q.isLoading ? (
          <Skeleton className="m-5 h-32" />
        ) : (
          <Table head={['Company', 'Plan', 'Employees', 'Accounts', 'Price / employee', 'Status', '']}>
            {q.data?.orgs.map((o) => (
              <tr key={o._id}>
                <Td>
                  <div className="font-medium">{o.name}</div>
                  <div className="text-xs text-zinc-500">{o.slug}</div>
                </Td>
                <Td>
                  <Select className="h-8 w-32" value={o.plan} onChange={(e) => upd.mutate({ id: o._id, body: { plan: e.target.value } })} aria-label="Plan">
                    {['trial', 'starter', 'growth', 'enterprise', 'internal'].map((p) => (
                      <option key={p}>{p}</option>
                    ))}
                  </Select>
                </Td>
                <Td className="tabular">{o.employees}</Td>
                <Td className="tabular">{o.accounts}</Td>
                <Td>
                  <Input
                    type="number"
                    className="h-8 w-24"
                    defaultValue={o.pricePerEmployeeInr}
                    onBlur={(e) => Number(e.target.value) !== o.pricePerEmployeeInr && upd.mutate({ id: o._id, body: { pricePerEmployeeInr: Number(e.target.value) } })}
                    aria-label="Price per employee in rupees"
                  />
                </Td>
                <Td>
                  <Badge color={o.status === 'active' ? 'green' : 'red'}>{o.status}</Badge>
                </Td>
                <Td>
                  <Button size="sm" variant={o.status === 'active' ? 'danger' : 'secondary'} onClick={() => (o.status === 'active' ? confirm(`Suspend ${o.name}? Its people lose access right away.`) : true) && upd.mutate({ id: o._id, body: { status: o.status === 'active' ? 'suspended' : 'active' } })}>
                    {o.status === 'active' ? 'Suspend' : 'Reactivate'}
                  </Button>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}

export function PlatformCosts() {
  const qc = useQueryClient();
  const [month, setMonth] = useState(monthKey());
  const q = useQuery({ queryKey: ['platform-costs', month], queryFn: () => api.get<CostReport>(`/platform/costs?month=${month}`) });
  const [bill, setBill] = useState({ provider: '', amountUsd: '' });
  const saveBill = useMutation({
    mutationFn: () => api.put('/platform/bills', { month, provider: bill.provider, amountUsd: Number(bill.amountUsd) }),
    onSuccess: () => {
      setBill({ provider: '', amountUsd: '' });
      qc.invalidateQueries({ queryKey: ['platform-costs'] });
    },
  });
  if (q.isLoading || !q.data) return <Skeleton className="h-96" />;
  const r = q.data;
  const t = r.totals!;
  const fx = r.fx;
  const estimate = t.usd + (r.unallocatedFixedUsd ?? 0);
  const diff = r.billedUsd ? r.billedUsd - estimate : null;

  return (
    <div>
      <PageHeader
        title="Costs & margin"
        subtitle={r.projectedFromDays ? `Projected for the whole month from ${r.projectedFromDays} days of metered usage.` : 'Full month.'}
        actions={<Input type="month" value={month} max={monthKey()} onChange={(e) => setMonth(e.target.value)} className="w-44" aria-label="Month" />}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Running cost" value={inr(estimate * fx)} hint={`${usd(estimate)} incl. ${usd(r.unallocatedFixedUsd ?? 0)} unused capacity`} />
        <Stat label="Revenue" value={inr(t.revenueInr)} hint={`${t.employees} employees across ${r.orgs.length} companies`} />
        <Stat label="Margin" value={inr(t.marginInr)} tone={t.marginInr >= 0 ? 'good' : 'bad'} hint={t.revenueInr ? `${Math.round((t.marginInr / t.revenueInr) * 100)}% of revenue` : 'Internal use only'} />
        <Stat label="AI spend" value={inr(t.aiUsd * fx)} hint={`≈ ${inr(t.aiIfClaudeUsd * fx)} if every answer used Opus`} />
      </div>

      <Card title="Each company" className="mt-6" pad={false}>
        <OrgTable r={r} />
      </Card>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Card title="Fixed monthly bills">
          <ul className="divide-y divide-zinc-100 text-sm">
            {r.settings.fixed?.map((f) => (
              <li key={f.name} className="flex justify-between py-2">
                <span className="text-zinc-600">{f.name}</span>
                <span className="tabular font-medium">{usd(f.monthlyUsd)}</span>
              </li>
            ))}
            <li className="flex justify-between py-2 font-semibold">
              <span>Total</span>
              <span className="tabular">{usd(r.fixedUsd ?? 0)}</span>
            </li>
          </ul>
        </Card>
        <Card title="Real bills vs estimate">
          {r.bills?.length ? (
            <ul className="divide-y divide-zinc-100 text-sm">
              {r.bills.map((b) => (
                <li key={b.provider} className="flex justify-between py-2">
                  <span className="text-zinc-600">
                    {b.provider} <span className="text-xs text-zinc-400">({b.source})</span>
                  </span>
                  <span className="tabular font-medium">{usd(b.amountUsd)}</span>
                </li>
              ))}
              <li className="flex justify-between py-2 font-semibold">
                <span>Billed</span>
                <span className="tabular">{usd(r.billedUsd ?? 0)}</span>
              </li>
              {diff != null && (
                <li className={`py-2 text-xs ${Math.abs(diff) / estimate > 0.15 ? 'text-amber-700' : 'text-zinc-500'}`}>
                  {diff > 0 ? `Bills are ${usd(diff)} above the estimate.` : `Bills are ${usd(-diff)} below the estimate.`} Check the fixed bill amounts if the gap stays large.
                </li>
              )}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">No invoices entered for {month} yet. Add them when they arrive to compare with the estimate.</p>
          )}
          <form
            className="mt-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              saveBill.mutate();
            }}
          >
            <Input placeholder="Provider, e.g. Render" value={bill.provider} onChange={(e) => setBill({ ...bill, provider: e.target.value })} required />
            <Input type="number" step="0.01" min={0} placeholder="USD" className="w-28" value={bill.amountUsd} onChange={(e) => setBill({ ...bill, amountUsd: e.target.value })} required />
            <Button variant="secondary" disabled={saveBill.isPending}>
              Save
            </Button>
          </form>
          <ErrorNote error={saveBill.error} />
        </Card>
      </div>

      <Card title="Requests per day, all companies" className="mt-5">
        <DailyBars daily={r.daily} metric="requests" label="requests" fmt={(n) => n.toLocaleString('en-IN')} />
      </Card>
      <p className="mt-4 text-xs text-zinc-500">
        Plans: {r.orgs.map((o) => (
          <span key={o.orgId} className="mr-2">
            {o.name} <PlanBadge plan={o.plan} />
          </span>
        ))}
      </p>
    </div>
  );
}

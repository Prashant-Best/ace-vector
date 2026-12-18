import { useQuery } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card, Input, PageHeader, Skeleton, Stat, Table, Td } from '../../components/ui';
import { api, inr, usd } from '../../lib/api';

export interface OrgCost {
  orgId: string; name: string; plan: string; employees: number; sharePct: number; requests: number; storageMb: number; aiQuestions: number; aiCacheHits: number; resumesScored: number;
  usd: { fixedShare: number; storage: number; transfer: number; email: number; ai: number; aiIfClaude: number; total: number };
  inr: { total: number; perEmployee: number; revenue: number; margin: number };
}
export interface CostReport {
  month: string; fx: number; projectedFromDays: number | null;
  settings: { ai: { model: string; inputPerMillionUsd: number; outputPerMillionUsd: number }; fixed?: { name: string; kind: string; monthlyUsd: number }[] };
  fixedUsd?: number; unallocatedFixedUsd?: number; bills?: { provider: string; amountUsd: number; source: string }[]; billedUsd?: number;
  totals?: { usd: number; inr: number; revenueInr: number; employees: number; aiUsd: number; aiIfClaudeUsd: number; marginInr: number };
  orgs: OrgCost[];
  daily: { _id: string; requests: number; aiQuestions: number; aiCostUsd: number; aiEstimatedCostUsd: number }[];
}

// Categorical slots 1-5 of the validated reference palette, in fixed order.
export const PARTS = [
  { key: 'fixedShare', label: 'Servers & database (share)', color: '#257de0' },
  { key: 'storage', label: 'Storage', color: '#f47230' },
  { key: 'transfer', label: 'Data transfer', color: '#00b894' },
  { key: 'email', label: 'Email', color: '#f2a600' },
  { key: 'ai', label: 'AI assistant', color: '#ee7fac' },
] as const;

export function monthKey() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()).slice(0, 7);
}

/** One horizontal stacked bar: where each rupee goes. 2px surface gaps between segments. */
export function Breakdown({ o, fx }: { o: OrgCost; fx: number }) {
  const total = o.usd.total || 1;
  const [hover, setHover] = useState<string | null>(null);
  return (
    <div>
      <div className="flex h-7 w-full gap-[2px] overflow-hidden rounded-[4px]" role="img" aria-label="Monthly cost split by category">
        {PARTS.map((p) => {
          const v = o.usd[p.key];
          if (v <= 0) return null;
          return (
            <div
              key={p.key}
              className="relative h-full transition-opacity"
              style={{ width: `${Math.max((v / total) * 100, 0.8)}%`, background: p.color, opacity: hover && hover !== p.key ? 0.35 : 1 }}
              onMouseEnter={() => setHover(p.key)}
              onMouseLeave={() => setHover(null)}
              title={`${p.label}: ${inr(v * fx)} (${Math.round((v / total) * 100)}%)`}
            />
          );
        })}
      </div>
      <ul className="mt-4 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        {PARTS.map((p) => (
          <li key={p.key} className="flex items-center gap-2" onMouseEnter={() => setHover(p.key)} onMouseLeave={() => setHover(null)}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} aria-hidden />
            <span className="flex-1 text-zinc-600">{p.label}</span>
            <span className="tabular font-medium text-ink">{inr(o.usd[p.key] * fx)}</span>
            <span className="tabular w-10 text-right text-xs text-zinc-500">{Math.round((o.usd[p.key] / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Daily requests: single series, one hue, thin bars with rounded tops, hover tooltip. */
export function DailyBars({ daily, metric, label, fmt }: { daily: CostReport['daily']; metric: 'requests' | 'aiQuestions'; label: string; fmt?: (n: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...daily.map((d) => d[metric]), 1);
  const H = 120;
  if (!daily.length) return <div className="py-8 text-center text-sm text-zinc-500">No usage recorded yet this month.</div>;
  const h = hover != null ? daily[hover] : null;
  return (
    <div>
      <div className="mb-2 h-5 text-xs text-zinc-500">
        {h ? (
          <>
            <span className="font-medium text-ink">{new Date(h._id + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span> · {(fmt ?? String)(h[metric])} {label}
          </>
        ) : (
          <>Peak {(fmt ?? String)(max)} {label} a day</>
        )}
      </div>
      <div className="relative flex items-end gap-[2px] border-b border-zinc-200" style={{ height: H }} onMouseLeave={() => setHover(null)}>
        {daily.map((d, i) => (
          <div key={d._id} className="flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)}>
            <div className="w-full rounded-t-[4px] transition-colors" style={{ height: Math.max((d[metric] / max) * H, 2), background: hover === i ? '#1b64be' : '#257de0' }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-zinc-400 tabular">
        <span>{daily[0]._id.slice(8)}</span>
        <span>{daily[daily.length - 1]._id.slice(8)}</span>
      </div>
    </div>
  );
}

export default function CompanyCosts() {
  const [month, setMonth] = useState(monthKey());
  const q = useQuery({ queryKey: ['costs-company', month], queryFn: () => api.get<CostReport>(`/costs/company?month=${month}`) });
  const [questions, setQuestions] = useState(10);
  const [headcount, setHeadcount] = useState<number | null>(null);
  if (q.isLoading || !q.data) return <Skeleton className="h-96" />;
  const r = q.data;
  const o = r.orgs[0];
  if (!o) return <Card>No cost data yet.</Card>;
  const fx = r.fx;
  const ai = r.settings.ai;
  // Typical assistant answer: ~1,800 input tokens (policy sections) + ~250 output tokens.
  const perQuestionUsd = (1800 * ai.inputPerMillionUsd + 250 * ai.outputPerMillionUsd) / 1_000_000;
  const people = headcount ?? o.employees;
  const whatIfAi = people * questions * perQuestionUsd * fx * 0.7; // ~30% answered from the reuse cache
  const baseNoAi = (o.usd.total - o.usd.ai) * fx * (people / Math.max(o.employees, 1));

  return (
    <div>
      <PageHeader
        title="What Ace Vector costs us"
        subtitle={r.projectedFromDays ? `Projected for the full month from ${r.projectedFromDays} days of real usage.` : 'Actual usage for the month.'}
        actions={<Input type="month" value={month} max={monthKey()} onChange={(e) => setMonth(e.target.value)} className="w-44" aria-label="Month" />}
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="This month" value={inr(o.inr.total)} hint={`${usd(o.usd.total)} at ₹${fx}/$`} />
        <Stat label="Per employee" value={inr(o.inr.perEmployee, 1)} hint={`${o.employees} employees and joiners`} />
        <Stat label="AI assistant" value={inr(o.usd.ai * fx)} hint={o.usd.ai === 0 ? `Demo mode. With Opus it would be ≈ ${inr(o.usd.aiIfClaude * fx)}` : `${o.aiQuestions} questions, ${o.aiCacheHits} reused free`} />
        <Stat label="Share of the servers" value={`${o.sharePct}%`} hint="By server time and data stored" />
      </div>

      <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card title="Where the money goes">
          <Breakdown o={o} fx={fx} />
          <p className="mt-5 flex gap-2 rounded-lg bg-zinc-50 px-3 py-2.5 text-xs leading-relaxed text-zinc-600">
            <Info size={14} className="mt-0.5 shrink-0" />
            Fixed bills (app server, database, hosting, queue) are split between companies by how much server time and storage each one uses. Storage, transfer, email and AI are charged to whoever used them.
          </p>
        </Card>
        <Card title="Requests per day">
          <DailyBars daily={r.daily} metric="requests" label="requests" fmt={(n) => n.toLocaleString('en-IN')} />
          <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
            <div>
              <div className="text-xs text-zinc-500">Requests</div>
              <div className="tabular font-medium">{o.requests.toLocaleString('en-IN')}</div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">Data stored</div>
              <div className="tabular font-medium">{o.storageMb} MB</div>
            </div>
            <div>
              <div className="text-xs text-zinc-500">Resumes scored</div>
              <div className="tabular font-medium">{o.resumesScored}</div>
            </div>
          </div>
        </Card>
      </div>

      <Card title="What if we switch on Claude Opus 5.5?" className="mt-5">
        <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            <label className="block text-sm">
              <span className="flex justify-between text-zinc-600">
                Employees <span className="tabular font-medium text-ink">{people}</span>
              </span>
              <input type="range" min={50} max={2000} step={10} value={people} onChange={(e) => setHeadcount(Number(e.target.value))} className="mt-2 w-full accent-ink" />
            </label>
            <label className="block text-sm">
              <span className="flex justify-between text-zinc-600">
                Questions per person per month <span className="tabular font-medium text-ink">{questions}</span>
              </span>
              <input type="range" min={0} max={40} value={questions} onChange={(e) => setQuestions(Number(e.target.value))} className="mt-2 w-full accent-ink" />
            </label>
            <p className="text-xs leading-relaxed text-zinc-500">
              Pricing used: {ai.model} at ${ai.inputPerMillionUsd} per million input tokens and ${ai.outputPerMillionUsd} per million output tokens. A typical answer reads about 1,800 tokens of policy and writes about 250, so roughly {inr(perQuestionUsd * fx, 2)} per question. About 30% of questions repeat and are answered free from the cache.
            </p>
          </div>
          <div className="grid content-start gap-3">
            <div className="flex items-baseline justify-between rounded-lg border border-zinc-200 px-4 py-3">
              <span className="text-sm text-zinc-600">Platform without AI</span>
              <span className="tabular font-semibold">{inr(baseNoAi)}</span>
            </div>
            <div className="flex items-baseline justify-between rounded-lg border border-zinc-200 px-4 py-3">
              <span className="text-sm text-zinc-600">AI assistant</span>
              <span className="tabular font-semibold">{inr(whatIfAi)}</span>
            </div>
            <div className="flex items-baseline justify-between rounded-lg bg-panel px-4 py-3 text-white">
              <span className="text-sm">Total per month</span>
              <span className="tabular text-lg font-semibold">{inr(baseNoAi + whatIfAi)}</span>
            </div>
            <div className="text-right text-sm text-zinc-600">
              <span className="tabular font-medium text-ink">{inr((baseNoAi + whatIfAi) / Math.max(people, 1), 1)}</span> per employee per month
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

export function PlanBadge({ plan }: { plan: string }) {
  return <Badge color={plan === 'internal' ? 'violet' : plan === 'growth' ? 'blue' : plan === 'trial' ? 'amber' : 'gray'}>{plan}</Badge>;
}

export function OrgTable({ r }: { r: CostReport }) {
  return (
    <Table head={['Company', 'Plan', 'Employees', 'Cost / month', 'Per employee', 'Revenue', 'Margin']}>
      {r.orgs.map((o) => (
        <tr key={o.orgId}>
          <Td className="font-medium">{o.name}</Td>
          <Td>
            <PlanBadge plan={o.plan} />
          </Td>
          <Td className="tabular">{o.employees}</Td>
          <Td className="tabular">{inr(o.inr.total)}</Td>
          <Td className="tabular">{inr(o.inr.perEmployee, 1)}</Td>
          <Td className="tabular">{o.plan === 'internal' ? <span className="text-zinc-400">internal</span> : inr(o.inr.revenue)}</Td>
          <Td className={`tabular font-medium ${o.inr.margin < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{o.plan === 'internal' ? '—' : inr(o.inr.margin)}</Td>
        </tr>
      ))}
    </Table>
  );
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, IndianRupee, Lock, Play, RefreshCw, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Card, Drawer, Empty, ErrorNote, Field, Input, PageHeader, Select, Skeleton, Stat, Switch, Table, Td, Textarea, cx } from '../../components/ui';
import { api, fmtDate, inr } from '../../lib/api';
import { monthLabel, PayslipDrawer } from '../shared/Payslips';

interface Totals { people: number; gross: number; deductions: number; net: number; employerCost: number; lopDays: number }
interface Run { _id: string; month: string; status: 'draft' | 'finalised'; totals?: Totals; finalisedAt?: string; finalisedByName?: string; missingSalary?: { personId: string; name: string }[] }
interface SlipRow {
  _id: string; name: string; employeeCode?: string; designation?: string; department?: string;
  lopDays: number; lopFromAttendance: number; lopOverride: number | null; notEmployedDays: number; paidDays: number; daysInMonth: number;
  gross: number; totalDeductions: number; net: number; bonus: number; otherDeduction: number; note?: string;
}

export default function Payroll() {
  const [tab, setTab] = useState<'runs' | 'salaries'>('runs');
  return (
    <div>
      <PageHeader
        title="Payroll"
        subtitle="Pay is worked out from each person's salary and their attendance. Check the month, then finalise it to share payslips."
        actions={
          <div className="inline-flex rounded-lg border border-zinc-200 bg-surface p-0.5 text-sm" role="tablist">
            {(['runs', 'salaries'] as const).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('rounded-md px-3 py-1.5 font-medium', tab === t ? 'bg-primary text-on-primary' : 'text-zinc-600 hover:text-ink')}>
                {t === 'runs' ? 'Monthly payroll' : 'Salaries'}
              </button>
            ))}
          </div>
        }
      />
      {tab === 'runs' ? <Runs /> : <Salaries />}
      <p className="mt-6 text-xs text-zinc-500">
        Deductions follow simple rules: PF 12% of basic (up to ₹1,800), ESI 0.75% when gross is ₹21,000 or less, Professional Tax by state, and income tax on the new regime. Check them with your CA before paying real salaries.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- Runs

function Runs() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['payroll-runs'], queryFn: () => api.get<{ runs: Run[]; current: string; people: number; withSalary: number }>('/payroll/runs') });
  const [month, setMonth] = useState<string | null>(null);
  const [newMonth, setNewMonth] = useState('');
  useEffect(() => {
    if (q.data && !month) setMonth(q.data.runs[0]?.month ?? null);
    if (q.data && !newMonth) setNewMonth(q.data.current);
  }, [q.data, month, newMonth]);
  const start = useMutation({
    mutationFn: (m: string) => api.post<{ run: Run }>('/payroll/runs', { month: m }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['payroll-runs'] });
      setMonth(r.run.month);
    },
  });

  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <ErrorNote error={q.error} />;
  const d = q.data!;
  const hasNew = d.runs.some((r) => r.month === newMonth);

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Run payroll for">
            <Input type="month" value={newMonth} max={d.current} onChange={(e) => setNewMonth(e.target.value)} className="w-48" />
          </Field>
          <Button disabled={!newMonth || hasNew || start.isPending} onClick={() => start.mutate(newMonth)}>
            <Play size={15} /> {start.isPending ? 'Working out pay…' : 'Start payroll'}
          </Button>
          <div className="ml-auto text-sm text-zinc-500">
            {d.withSalary} of {d.people} employees have a salary set
          </div>
        </div>
        {hasNew && <p className="mt-2 text-xs text-zinc-500">Payroll for {monthLabel(newMonth)} already exists. Open it below.</p>}
        {start.error && <div className="mt-3"><ErrorNote error={start.error} /></div>}
      </Card>

      {d.runs.length === 0 ? (
        <Card>
          <Empty title="No payroll yet" icon={<IndianRupee size={22} />}>
            Pick a month and start payroll. You can check and change it before it is final.
          </Empty>
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Payroll months">
            {d.runs.map((r) => (
              <button
                key={r._id}
                role="tab"
                aria-selected={month === r.month}
                onClick={() => setMonth(r.month)}
                className={cx('inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm', month === r.month ? 'border-primary bg-brand-50 font-medium text-ink' : 'border-zinc-200 bg-surface text-zinc-600 hover:text-ink')}
              >
                {monthLabel(r.month)}
                {r.status === 'finalised' ? <Lock size={13} className="text-emerald-700" /> : <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-label="Draft" />}
              </button>
            ))}
          </div>
          {month && <RunDetail key={month} month={month} onDeleted={() => setMonth(null)} />}
        </>
      )}
    </div>
  );
}

function RunDetail({ month, onDeleted }: { month: string; onDeleted: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['payroll-run', month], queryFn: () => api.get<{ run: Run; payslips: SlipRow[] }>(`/payroll/runs/${month}`) });
  const [find, setFind] = useState('');
  const [edit, setEdit] = useState<SlipRow | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['payroll-run', month] });
    qc.invalidateQueries({ queryKey: ['payroll-runs'] });
  };
  const recalc = useMutation({ mutationFn: () => api.post(`/payroll/runs/${month}/recalculate`), onSuccess: refresh });
  const finalise = useMutation({ mutationFn: () => api.post(`/payroll/runs/${month}/finalise`), onSuccess: () => { setConfirm(false); refresh(); } });
  const remove = useMutation({ mutationFn: () => api.del(`/payroll/runs/${month}`), onSuccess: () => { qc.invalidateQueries({ queryKey: ['payroll-runs'] }); onDeleted(); } });

  const rows = useMemo(() => {
    const s = find.trim().toLowerCase();
    const all = q.data?.payslips ?? [];
    return s ? all.filter((p) => `${p.name} ${p.employeeCode ?? ''} ${p.department ?? ''}`.toLowerCase().includes(s)) : all;
  }, [q.data, find]);

  if (q.isLoading) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} />;
  const { run } = q.data!;
  const t = run.totals ?? { people: 0, gross: 0, deductions: 0, net: 0, employerCost: 0, lopDays: 0 };
  const draft = run.status === 'draft';
  const withLop = q.data!.payslips.filter((p) => p.lopDays > 0).length;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="People paid" value={t.people} hint={withLop ? `${withLop} with unpaid days (${t.lopDays} days)` : 'No unpaid days'} />
        <Stat label="Gross pay" value={inr(t.gross)} />
        <Stat label="Deductions" value={inr(t.deductions)} hint="PF, ESI, PT and TDS" />
        <Stat label="Net pay to employees" value={inr(t.net)} hint={`Company cost ${inr(t.employerCost)}`} tone="good" />
      </div>

      {!!run.missingSalary?.length && (
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <div>
            <b>{run.missingSalary.length} {run.missingSalary.length === 1 ? 'person has' : 'people have'} no salary set</b> and {run.missingSalary.length === 1 ? 'is' : 'are'} left out:{' '}
            {run.missingSalary.slice(0, 6).map((m) => m.name).join(', ')}
            {run.missingSalary.length > 6 && ` and ${run.missingSalary.length - 6} more`}. Set it under Salaries, then press Recalculate.
          </div>
        </div>
      )}

      <Card
        pad={false}
        title={
          <span className="flex items-center gap-2">
            {monthLabel(month)} {draft ? <Badge color="amber">Draft</Badge> : <Badge color="green">Finalised</Badge>}
          </span>
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-zinc-400" />
              <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a person" className="h-8 w-44 pl-8 text-[13px]" aria-label="Find a person" />
            </div>
            {draft && (
              <>
                <Button variant="ghost" size="sm" onClick={() => remove.mutate()} disabled={remove.isPending} title="Delete this draft">
                  <Trash2 size={15} />
                </Button>
                <Button variant="secondary" size="sm" onClick={() => recalc.mutate()} disabled={recalc.isPending}>
                  <RefreshCw size={15} className={recalc.isPending ? 'animate-spin' : ''} /> Recalculate
                </Button>
                <Button size="sm" onClick={() => setConfirm(true)}>
                  <CheckCircle2 size={15} /> Finalise
                </Button>
              </>
            )}
          </div>
        }
      >
        {!draft && (
          <p className="border-b border-zinc-100 px-5 py-2.5 text-xs text-zinc-500">
            Finalised by {run.finalisedByName} on {fmtDate(run.finalisedAt)}. Payslips are shared with each employee and can no longer change.
          </p>
        )}
        {(recalc.error || remove.error) && <div className="px-5 pt-3"><ErrorNote error={recalc.error ?? remove.error} /></div>}
        <Table head={['Person', 'Paid days', 'Unpaid days', 'Gross', 'Deductions', 'Net pay', '']}>
          {rows.slice(0, 400).map((p) => (
            <tr key={p._id} className="hover:bg-zinc-50">
              <Td>
                <div className="font-medium">{p.name}</div>
                <div className="text-xs text-zinc-500">{[p.employeeCode, p.department].filter(Boolean).join(' · ')}</div>
              </Td>
              <Td className="tabular">{p.paidDays} / {p.daysInMonth}</Td>
              <Td className="tabular">
                {p.lopDays > 0 ? <span className="font-medium text-red-700">{p.lopDays}</span> : <span className="text-zinc-400">0</span>}
                {p.lopOverride !== null && p.lopOverride !== undefined && <span className="ml-1.5 text-xs text-zinc-500">(changed by HR)</span>}
                {p.notEmployedDays > 0 && <div className="text-xs text-zinc-500">+{p.notEmployedDays} not yet joined / left</div>}
              </Td>
              <Td className="tabular">{inr(p.gross)}{p.bonus > 0 && <div className="text-xs text-emerald-700">incl. {inr(p.bonus)} bonus</div>}</Td>
              <Td className="tabular">{inr(p.totalDeductions)}</Td>
              <Td className="tabular font-semibold">{inr(p.net)}</Td>
              <Td className="text-right whitespace-nowrap">
                <Button variant="ghost" size="sm" onClick={() => setView(p._id)}>Payslip</Button>
                {draft && <Button variant="ghost" size="sm" onClick={() => setEdit(p)}>Adjust</Button>}
              </Td>
            </tr>
          ))}
        </Table>
        {rows.length === 0 && <p className="px-5 py-6 text-center text-sm text-zinc-500">No one matches.</p>}
      </Card>

      <Drawer open={confirm} onClose={() => setConfirm(false)} title={`Finalise ${monthLabel(month)}?`}>
        <div className="space-y-4 text-sm">
          <p>This works out pay once more from the latest attendance, then locks the month:</p>
          <ul className="list-disc space-y-1 pl-5 text-zinc-600">
            <li>{t.people} payslips are shared with employees, and each person gets a notification.</li>
            <li>Net pay {inr(t.net)}, deductions {inr(t.deductions)}.</li>
            <li>Nothing in this month can be changed after this.</li>
          </ul>
          {finalise.error && <ErrorNote error={finalise.error} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(false)}>Cancel</Button>
            <Button onClick={() => finalise.mutate()} disabled={finalise.isPending}>{finalise.isPending ? 'Finalising…' : 'Finalise and share payslips'}</Button>
          </div>
        </div>
      </Drawer>

      {edit && <AdjustDrawer slip={edit} onClose={() => setEdit(null)} onSaved={refresh} />}
      <PayslipDrawer id={view} onClose={() => setView(null)} />
    </div>
  );
}

function AdjustDrawer({ slip, onClose, onSaved }: { slip: SlipRow; onClose: () => void; onSaved: () => void }) {
  const [override, setOverride] = useState(slip.lopOverride !== null && slip.lopOverride !== undefined);
  const [lop, setLop] = useState(String(slip.lopOverride ?? slip.lopFromAttendance));
  const [bonus, setBonus] = useState(String(slip.bonus || ''));
  const [other, setOther] = useState(String(slip.otherDeduction || ''));
  const [note, setNote] = useState(slip.note ?? '');
  const save = useMutation({
    mutationFn: () => api.patch(`/payroll/payslips/${slip._id}`, { lopOverride: override ? Number(lop) : null, bonus: Number(bonus || 0), otherDeduction: Number(other || 0), note }),
    onSuccess: () => { onSaved(); onClose(); },
  });
  return (
    <Drawer open onClose={onClose} title={`Adjust pay · ${slip.name}`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <div className="rounded-lg bg-zinc-50 px-4 py-3 text-sm">
          Attendance shows <b>{slip.lopFromAttendance}</b> unpaid {slip.lopFromAttendance === 1 ? 'day' : 'days'} this month (absent = 1, half day = ½, unpaid leave = 1).
        </div>
        <LabeledSwitch checked={override} onChange={setOverride} label={"Use a different number of unpaid days"} />
        {override && (
          <Field label="Unpaid days" hint="Use halves for half days, for example 1.5">
            <Input type="number" min={0} max={31} step={0.5} value={lop} onChange={(e) => setLop(e.target.value)} required />
          </Field>
        )}
        <Field label="Bonus or other earning (₹)" hint="Added to this month's gross pay">
          <Input type="number" min={0} value={bonus} onChange={(e) => setBonus(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Other deduction (₹)" hint="For example a salary advance being paid back">
          <Input type="number" min={0} value={other} onChange={(e) => setOther(e.target.value)} placeholder="0" />
        </Field>
        <Field label="Note on the payslip">
          <Textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
        {save.error && <ErrorNote error={save.error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save and recalculate'}</Button>
        </div>
      </form>
    </Drawer>
  );
}

// ---------------------------------------------------------------- Salaries

interface SalaryRow {
  _id: string; name: string; employeeCode?: string; designation?: string; location?: string; status: string;
  salary: { ctcAnnual: number; ptState: string; pf: boolean; effectiveFrom?: string; updatedAt?: string; monthlyGross: number } | null;
  suggestedPtState: string;
}

function Salaries() {
  const q = useQuery({ queryKey: ['payroll-salaries'], queryFn: () => api.get<{ people: SalaryRow[]; states: Record<string, string> }>('/payroll/salaries') });
  const [find, setFind] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [edit, setEdit] = useState<SalaryRow | null>(null);
  const rows = useMemo(() => {
    const s = find.trim().toLowerCase();
    return (q.data?.people ?? []).filter((p) => (!onlyMissing || !p.salary) && (!s || `${p.name} ${p.employeeCode ?? ''} ${p.designation ?? ''}`.toLowerCase().includes(s)));
  }, [q.data, find, onlyMissing]);
  if (q.isLoading) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorNote error={q.error} />;
  const missing = q.data!.people.filter((p) => !p.salary).length;
  return (
    <>
      <Card
        pad={false}
        title={`Salaries · ${q.data!.people.length - missing} of ${q.data!.people.length} set`}
        action={
          <div className="flex flex-wrap items-center gap-3">
            {missing > 0 && <LabeledSwitch checked={onlyMissing} onChange={setOnlyMissing} label={`Only the ${missing} without a salary`} />}
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-zinc-400" />
              <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a person" className="h-8 w-44 pl-8 text-[13px]" aria-label="Find a person" />
            </div>
          </div>
        }
      >
        <Table head={['Person', 'Annual CTC', 'Monthly gross', 'Professional Tax', 'PF', '']}>
          {rows.slice(0, 400).map((p) => (
            <tr key={p._id} className="hover:bg-zinc-50">
              <Td>
                <div className="font-medium">{p.name} {p.status === 'joiner' && <Badge color="blue">Joining</Badge>}</div>
                <div className="text-xs text-zinc-500">{[p.employeeCode, p.designation, p.location].filter(Boolean).join(' · ')}</div>
              </Td>
              {p.salary ? (
                <>
                  <Td className="tabular">{inr(p.salary.ctcAnnual)}</Td>
                  <Td className="tabular">{inr(p.salary.monthlyGross)}</Td>
                  <Td>{q.data!.states[p.salary.ptState] ?? p.salary.ptState}</Td>
                  <Td>{p.salary.pf ? 'Yes' : 'No'}</Td>
                </>
              ) : (
                <Td className="text-amber-700" >
                  <span className="text-sm">No salary set</span>
                </Td>
              )}
              {!p.salary && <><Td /><Td /><Td /></>}
              <Td className="text-right">
                <Button variant={p.salary ? 'ghost' : 'secondary'} size="sm" onClick={() => setEdit(p)}>{p.salary ? 'Change' : 'Set salary'}</Button>
              </Td>
            </tr>
          ))}
        </Table>
        {rows.length === 0 && <p className="px-5 py-6 text-center text-sm text-zinc-500">No one matches.</p>}
      </Card>
      {edit && <SalaryDrawer person={edit} states={q.data!.states} onClose={() => setEdit(null)} />}
    </>
  );
}

interface Preview {
  breakup: { monthly: number; basic: number; hra: number; special: number; gross: number; employerPf: number; employerEsi: number; esi: boolean };
  month: { deductions: { code: string; label: string; amount: number }[]; totalDeductions: number; net: number };
}

function SalaryDrawer({ person, states, onClose }: { person: SalaryRow; states: Record<string, string>; onClose: () => void }) {
  const qc = useQueryClient();
  const [ctc, setCtc] = useState(String(person.salary?.ctcAnnual ?? ''));
  const [pt, setPt] = useState(person.salary?.ptState ?? person.suggestedPtState);
  const [pf, setPf] = useState(person.salary?.pf ?? true);
  const ctcNum = Number(ctc);
  const valid = ctcNum >= 60000;
  const [debounced, setDebounced] = useState({ ctc: ctcNum, pt, pf });
  useEffect(() => {
    const t = setTimeout(() => setDebounced({ ctc: ctcNum, pt, pf }), 300);
    return () => clearTimeout(t);
  }, [ctcNum, pt, pf]);
  const preview = useQuery({
    queryKey: ['salary-preview', debounced],
    queryFn: () => api.post<Preview>('/payroll/salaries/preview', { ctcAnnual: debounced.ctc, ptState: debounced.pt, pf: debounced.pf }),
    enabled: debounced.ctc >= 60000,
  });
  const save = useMutation({
    mutationFn: () => api.put(`/payroll/salaries/${person._id}`, { ctcAnnual: ctcNum, ptState: pt, pf }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['payroll-salaries'] });
      qc.invalidateQueries({ queryKey: ['payroll-runs'] });
      onClose();
    },
  });
  const b = preview.data?.breakup;
  return (
    <Drawer open onClose={onClose} title={`Salary · ${person.name}`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Annual CTC (₹)" hint="Cost to company for a year, including employer PF and ESI">
          <Input type="number" min={60000} step={1000} value={ctc} onChange={(e) => setCtc(e.target.value)} required autoFocus />
        </Field>
        <Field label="Professional Tax state" hint={person.location ? `Suggested from location: ${person.location}` : undefined}>
          <Select value={pt} onChange={(e) => setPt(e.target.value)}>
            {Object.entries(states).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <LabeledSwitch checked={pf} onChange={setPf} label={"Provident Fund applies"} />

        {valid && b && (
          <div className="rounded-lg border border-zinc-200 text-sm">
            <div className="border-b border-zinc-100 px-4 py-2 text-xs font-medium text-zinc-500">A full month at this salary</div>
            <dl className="divide-y divide-zinc-100">
              {[
                ['Basic (40% of CTC)', b.basic],
                ['House rent allowance', b.hra],
                ['Special allowance', b.special],
                ['Gross pay', b.gross, true],
                ...preview.data!.month.deductions.map((d) => [`− ${d.label}`, d.amount] as [string, number]),
                ['Net pay', preview.data!.month.net, true],
              ].map(([k, v, strong]) => (
                <div key={String(k)} className={cx('flex justify-between px-4 py-1.5', strong === true && 'font-semibold')}>
                  <dt>{k}</dt>
                  <dd className="tabular">{inr(Number(v))}</dd>
                </div>
              ))}
            </dl>
            <div className="border-t border-zinc-100 px-4 py-2 text-xs text-zinc-500">
              Company also pays {b.employerPf ? `PF ${inr(b.employerPf)}` : 'no PF'}{b.esi ? ` and ESI ${inr(b.employerEsi)}` : ''} a month.
            </div>
          </div>
        )}
        {save.error && <ErrorNote error={save.error} />}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button disabled={!valid || save.isPending}>{save.isPending ? 'Saving…' : 'Save salary'}</Button>
        </div>
        <p className="text-xs text-zinc-500">A new salary is used from the next payroll you start or recalculate. Finalised months do not change.</p>
      </form>
    </Drawer>
  );
}

function LabeledSwitch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <div className="flex items-center gap-2.5 text-sm">
      <Switch checked={checked} onChange={onChange} label={label} />
      <span className="cursor-pointer select-none" onClick={() => onChange(!checked)}>{label}</span>
    </div>
  );
}

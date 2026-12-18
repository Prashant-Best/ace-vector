import { useQuery } from '@tanstack/react-query';
import { FileText, Printer } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, Drawer, Empty, ErrorNote, PageHeader, Skeleton } from '../../components/ui';
import { api, inr } from '../../lib/api';
import { useSession } from '../../lib/auth';

interface Line { code: string; label: string; amount: number }
export interface PayslipFull {
  _id: string;
  month: string;
  status: 'draft' | 'finalised';
  name: string;
  employeeCode?: string;
  designation?: string;
  department?: string;
  location?: string;
  ptState?: string;
  daysInMonth: number;
  notEmployedDays: number;
  lopDays: number;
  paidDays: number;
  note?: string;
  earnings: Line[];
  deductions: Line[];
  employer: Line[];
  gross: number;
  totalDeductions: number;
  net: number;
  employerCost: number;
}

export const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleString('en-IN', { month: 'long', year: 'numeric' });

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function under100(n: number) {
  return n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
}
function under1000(n: number) {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? `${ONES[h]} hundred` : '', rest ? under100(rest) : ''].filter(Boolean).join(' ');
}
/** 123456 → "One lakh twenty-three thousand four hundred fifty-six rupees only" (Indian numbering). */
export function rupeesInWords(n: number) {
  n = Math.round(n);
  if (n === 0) return 'Zero rupees only';
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  const lakh = Math.floor((n % 10_000_000) / 100_000);
  const thousand = Math.floor((n % 100_000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${under1000(crore)} crore`);
  if (lakh) parts.push(`${under100(lakh)} lakh`);
  if (thousand) parts.push(`${under100(thousand)} thousand`);
  if (rest) parts.push(under1000(rest));
  const s = parts.join(' ') + ' rupees only';
  return s[0].toUpperCase() + s.slice(1);
}

function Lines({ title, lines, totalLabel, total }: { title: string; lines: Line[]; totalLabel: string; total: number }) {
  return (
    <div>
      <div className="flex justify-between border-b border-zinc-200 pb-2 text-xs font-medium text-zinc-500">
        <span>{title}</span>
        <span>Amount</span>
      </div>
      {lines.length === 0 && <div className="border-b border-zinc-100 py-1.5 text-zinc-400">None</div>}
      {lines.map((l) => (
        <div key={l.code} className="flex justify-between gap-3 border-b border-zinc-100 py-1.5">
          <span>{l.label}</span>
          <span className="tabular">{inr(l.amount)}</span>
        </div>
      ))}
      <div className="flex justify-between gap-3 py-2 font-semibold">
        <span>{totalLabel}</span>
        <span className="tabular">{inr(total)}</span>
      </div>
    </div>
  );
}

/** The payslip itself. Printing the page prints only this. */
export function PayslipDoc({ slip, orgName }: { slip: PayslipFull; orgName?: string }) {
  return (
    <div className="payslip rounded-xl border border-zinc-200 bg-surface p-6 text-[13px] text-ink">
      <div className="flex items-start justify-between gap-4 border-b border-zinc-200 pb-4">
        <div>
          <div className="text-base font-semibold">{orgName ?? 'Payslip'}</div>
          <div className="text-zinc-500">Payslip for {monthLabel(slip.month)}</div>
        </div>
        {slip.status === 'draft' && <span className="rounded-md bg-amber-100 px-2 py-1 text-xs font-medium text-amber-800">Draft, not final</span>}
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 border-b border-zinc-200 py-4 sm:grid-cols-3">
        {[
          ['Name', slip.name],
          ['Employee code', slip.employeeCode ?? '-'],
          ['Designation', slip.designation ?? '-'],
          ['Department', slip.department ?? '-'],
          ['Location', slip.location ?? '-'],
          ['Paid days', `${slip.paidDays} of ${slip.daysInMonth}`],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-zinc-500">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
        {slip.lopDays > 0 && (
          <div>
            <dt className="text-xs text-zinc-500">Unpaid days</dt>
            <dd className="tabular font-medium">{slip.lopDays}</dd>
          </div>
        )}
        {slip.notEmployedDays > 0 && (
          <div>
            <dt className="text-xs text-zinc-500">Days before joining / after leaving</dt>
            <dd className="tabular font-medium">{slip.notEmployedDays}</dd>
          </div>
        )}
      </dl>

      <div className="mt-4 grid gap-x-8 gap-y-5 sm:grid-cols-2 print:grid-cols-2">
        <Lines title="Earnings" lines={slip.earnings} totalLabel="Gross earnings" total={slip.gross} />
        <Lines title="Deductions" lines={slip.deductions} totalLabel="Total deductions" total={slip.totalDeductions} />
      </div>

      <div className="mt-4 flex flex-wrap items-end justify-between gap-3 rounded-lg bg-brand-50 px-4 py-3">
        <div>
          <div className="text-xs text-zinc-600">Net pay</div>
          <div className="text-xs text-zinc-600">{rupeesInWords(slip.net)}</div>
        </div>
        <div className="tabular text-2xl font-semibold tracking-tight">{inr(slip.net)}</div>
      </div>

      {slip.employer.length > 0 && (
        <p className="mt-3 text-xs text-zinc-500">
          Paid by the company on top of this, as part of your CTC: {slip.employer.map((e) => `${e.label} ${inr(e.amount)}`).join(' · ')}.
        </p>
      )}
      {slip.note && <p className="mt-2 text-xs text-zinc-500">Note: {slip.note}</p>}
      <p className="mt-4 border-t border-zinc-100 pt-3 text-[11px] text-zinc-400">This payslip was made by the company's payroll system and does not need a signature.</p>
    </div>
  );
}

/** Opens one payslip in a drawer, with a Print / save as PDF button. */
export function PayslipDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const s = useSession();
  const q = useQuery({ queryKey: ['payslip', id], queryFn: () => api.get<{ payslip: PayslipFull }>(`/payroll/payslips/${id}`), enabled: !!id });
  return (
    <Drawer open={!!id} onClose={onClose} wide title={q.data ? `Payslip · ${monthLabel(q.data.payslip.month)}` : 'Payslip'}>
      {q.isLoading && <Skeleton className="h-96" />}
      {q.error && <ErrorNote error={q.error} />}
      {q.data && (
        <div className="space-y-4">
          <div className="flex justify-end print:hidden">
            <Button variant="secondary" size="sm" onClick={() => window.print()}>
              <Printer size={15} /> Print or save as PDF
            </Button>
          </div>
          <div className="print-area">
            <PayslipDoc slip={q.data.payslip} orgName={s.data?.organizations.find((o) => o.id === s.data?.activeOrgId)?.name} />
          </div>
        </div>
      )}
    </Drawer>
  );
}

interface Mine { _id: string; month: string; gross: number; totalDeductions: number; net: number; paidDays: number; daysInMonth: number }

export default function MyPayslips() {
  const q = useQuery({ queryKey: ['my-payslips'], queryFn: () => api.get<{ payslips: Mine[] }>('/payroll/my') });
  const [open, setOpen] = useState<string | null>(null);
  const list = q.data?.payslips ?? [];
  return (
    <div>
      <PageHeader title="My payslips" subtitle="Your pay for each month, once HR has finalised it. Only you, HR and the company admin can see these." />
      {q.error && <ErrorNote error={q.error} />}
      {q.isLoading ? (
        <Skeleton className="h-48" />
      ) : list.length === 0 ? (
        <Card>
          <Empty title="No payslips yet" icon={<FileText size={22} />}>
            Your payslip shows here after HR finalises the month's payroll.
          </Empty>
        </Card>
      ) : (
        <Card pad={false}>
          <ul className="divide-y divide-zinc-100">
            {list.map((p) => (
              <li key={p._id}>
                <button onClick={() => setOpen(p._id)} className="flex w-full items-center gap-4 px-5 py-3.5 text-left hover:bg-zinc-50">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700">
                    <FileText size={17} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium">{monthLabel(p.month)}</span>
                    <span className="tabular block text-xs text-zinc-500">
                      {p.paidDays} of {p.daysInMonth} days paid · gross {inr(p.gross)} · deductions {inr(p.totalDeductions)}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="tabular block font-semibold">{inr(p.net)}</span>
                    <span className="block text-xs text-zinc-500">net pay</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <PayslipDrawer id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

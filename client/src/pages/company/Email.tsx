import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, CircleAlert, Mail, RotateCcw, Search, Send } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, Drawer, Empty, ErrorNote, Input, PageHeader, Select, Skeleton, Stat, Table, Td } from '../../components/ui';
import { ago, api } from '../../lib/api';

interface Status {
  provider: string;
  configured: boolean;
  hasKey: boolean;
  from: string | null;
  appUrl: string;
  last30Days: Record<string, number>;
}
interface Row {
  _id: string;
  to: string;
  toName?: string;
  subject: string;
  kind: string;
  status: 'queued' | 'sending' | 'sent' | 'failed' | 'skipped';
  reason?: string;
  attempts: number;
  createdAt: string;
  sentAt?: string;
}

const STATUS: Record<Row['status'], { label: string; color: 'green' | 'amber' | 'red' | 'gray' | 'blue' }> = {
  sent: { label: 'Sent', color: 'green' },
  queued: { label: 'Waiting', color: 'blue' },
  sending: { label: 'Sending', color: 'blue' },
  failed: { label: 'Failed', color: 'red' },
  skipped: { label: 'Not sent', color: 'gray' },
};

const KIND: Record<string, string> = {
  offer_letter: 'Offer letter',
  application_received: 'Application received',
  candidate_update: 'Candidate update',
  welcome: 'Welcome',
  leave: 'Leave',
  ticket: 'Helpdesk',
  payslip: 'Payslip',
  payroll: 'Payroll',
  asset: 'Asset',
  test: 'Test',
  notification: 'Notification',
};

export default function Email() {
  const qc = useQueryClient();
  const status = useQuery({
    queryKey: ['email-status'],
    queryFn: () => api.get<Status>('/email/status'),
  });
  const [filter, setFilter] = useState('');
  const [find, setFind] = useState('');
  const log = useQuery({
    queryKey: ['email-log', filter, find],
    queryFn: () => api.get<{ emails: Row[] }>(`/email/log?${new URLSearchParams({ ...(filter && { status: filter }), ...(find && { find }) })}`),
    refetchInterval: 5000,
  });
  const [open, setOpen] = useState<string | null>(null);
  const [testNote, setTestNote] = useState<string | null>(null);
  const test = useMutation({
    mutationFn: () => api.post<{ email: { status: string; reason?: string; to: string } }>('/email/test'),
    onSuccess: (r) => {
      setTestNote(r.email.status === 'skipped' ? `Not sent to ${r.email.to}: ${r.email.reason}.` : `Test email on its way to ${r.email.to}. It shows as Sent below once Brevo accepts it.`);
      qc.invalidateQueries({ queryKey: ['email-log'] });
      qc.invalidateQueries({ queryKey: ['email-status'] });
    },
  });
  const s = status.data;
  const c = s?.last30Days ?? {};

  return (
    <div>
      <PageHeader title="Email" subtitle="Offer letters, payslip alerts, leave and helpdesk updates go out by email as well as in the app." />
      <div className="space-y-5">
        {status.error && <ErrorNote error={status.error} />}
        {s && (
          <Card>
            <div className="flex flex-wrap items-start gap-4">
              {s.configured ? <CheckCircle2 className="mt-0.5 shrink-0 text-emerald-600" size={22} /> : <CircleAlert className="mt-0.5 shrink-0 text-amber-600" size={22} />}
              <div className="min-w-0 flex-1 text-sm">
                <div className="font-semibold">{s.configured ? `Connected to ${s.provider}` : 'Email is not set up yet'}</div>
                {s.configured ? (
                  <p className="mt-1 text-zinc-600">
                    Sending as {s.from}. Links in emails open {s.appUrl}.
                  </p>
                ) : (
                  <div className="mt-1 space-y-1 text-zinc-600">
                    <p>Everything still works, and every email is kept in the log below as "Not sent". To send real emails, the server needs a Brevo account:</p>
                    <ol className="list-decimal space-y-0.5 pl-5">
                      <li>In Brevo, add and verify the sender address (or your whole domain) under Senders, domains and dedicated IPs.</li>
                      <li>Create an API key under SMTP and API.</li>
                      <li>
                        On the server (Render → Environment), set <code className="rounded bg-zinc-100 px-1">BREVO_API_KEY</code>
                        {!s.hasKey ? '' : ' (done)'} and <code className="rounded bg-zinc-100 px-1">EMAIL_FROM_ADDRESS</code>, then redeploy.
                      </li>
                    </ol>
                  </div>
                )}
                <p className="mt-2 text-xs text-zinc-500">Demo addresses (ending in .example) are never emailed.</p>
              </div>
              <Button variant="secondary" onClick={() => test.mutate()} disabled={test.isPending}>
                <Send size={15} /> {test.isPending ? 'Sending…' : 'Send me a test email'}
              </Button>
            </div>
            {testNote && <p className="mt-3 rounded-lg bg-zinc-50 px-3 py-2 text-sm">{testNote}</p>}
            {test.error && (
              <div className="mt-3">
                <ErrorNote error={test.error} />
              </div>
            )}
          </Card>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Sent, last 30 days" value={c.sent ?? 0} tone="good" />
          <Stat label="Waiting" value={(c.queued ?? 0) + (c.sending ?? 0)} />
          <Stat label="Failed" value={c.failed ?? 0} tone={c.failed ? 'bad' : undefined} />
          <Stat label="Not sent" value={c.skipped ?? 0} hint="Demo addresses, or email not set up" />
        </div>

        <Card
          pad={false}
          title="Email log"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select value={filter} onChange={(e) => setFilter(e.target.value)} className="h-8 w-36 text-[13px]" aria-label="Status">
                <option value="">All</option>
                {Object.entries(STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </Select>
              <div className="relative">
                <Search size={15} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-zinc-400" />
                <Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Person or subject" className="h-8 w-48 pl-8 text-[13px]" aria-label="Find" />
              </div>
            </div>
          }
        >
          {log.isLoading ? (
            <div className="p-5">
              <Skeleton className="h-40" />
            </div>
          ) : !log.data?.emails.length ? (
            <Empty title="No emails yet" icon={<Mail size={22} />}>
              Emails show here as soon as the app sends one.
            </Empty>
          ) : (
            <Table head={['To', 'Subject', 'Type', 'Status', 'When']}>
              {log.data.emails.map((e) => (
                <tr key={e._id} className="cursor-pointer hover:bg-zinc-50" onClick={() => setOpen(e._id)}>
                  <Td>
                    <div className="font-medium">{e.toName ?? e.to}</div>
                    <div className="text-xs text-zinc-500">{e.to}</div>
                  </Td>
                  <Td className="max-w-xs truncate">{e.subject}</Td>
                  <Td className="whitespace-nowrap text-zinc-600">{KIND[e.kind] ?? e.kind}</Td>
                  <Td>
                    <Badge color={STATUS[e.status].color}>{STATUS[e.status].label}</Badge>
                    {e.reason && e.status !== 'sent' && <div className="mt-1 w-40 text-xs text-zinc-500">{e.reason}</div>}
                  </Td>
                  <Td className="whitespace-nowrap text-zinc-500">{ago(e.createdAt)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
      {open && <EmailDrawer id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function EmailDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['email', id],
    queryFn: () => api.get<{ email: Row & { html?: string } }>(`/email/log/${id}`),
  });
  const retry = useMutation({
    mutationFn: () => api.post(`/email/log/${id}/retry`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['email-log'] });
      qc.invalidateQueries({ queryKey: ['email', id] });
    },
  });
  const e = q.data?.email;
  return (
    <Drawer open onClose={onClose} wide title={e?.subject ?? 'Email'}>
      {q.isLoading && <Skeleton className="h-96" />}
      {q.error && <ErrorNote error={q.error} />}
      {e && (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge color={STATUS[e.status].color}>{STATUS[e.status].label}</Badge>
            <span className="text-zinc-600">to {e.toName ? `${e.toName} <${e.to}>` : e.to}</span>
            {e.status === 'failed' && e.kind !== 'offer_letter' && (
              <Button size="sm" variant="secondary" className="ml-auto" onClick={() => retry.mutate()} disabled={retry.isPending}>
                <RotateCcw size={14} /> Send again
              </Button>
            )}
          </div>
          {e.reason && <p className="rounded-lg bg-zinc-50 px-3 py-2 text-zinc-600">{e.reason}</p>}
          {retry.error && <ErrorNote error={retry.error} />}
          {/* The email exactly as the person sees it. Sandboxed: no scripts, links open in a new tab. */}
          <iframe
            title="Email preview"
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            srcDoc={(e.html ?? '').replace('<head>', '<head><base target="_blank">').replace('<html>', '<html><head><base target="_blank"></head>')}
            className="h-[560px] w-full rounded-lg border border-zinc-200 bg-white"
          />
        </div>
      )}
    </Drawer>
  );
}

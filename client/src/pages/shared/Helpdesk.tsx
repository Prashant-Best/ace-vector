import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlarmClock, CircleCheck, LifeBuoy, Lightbulb, Lock, Plus, Send } from 'lucide-react';
import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Avatar, Badge, Button, Card, Drawer, Empty, ErrorNote, Field, Input, PageHeader, Select, Skeleton, Stat, STATUS_COLOR, STATUS_LABEL, Textarea, cx } from '../../components/ui';
import { ago, api, fmtDate } from '../../lib/api';
import { useSession } from '../../lib/auth';
import { TYPE_ICON, type AssetItem } from '../company/Assets';

interface TicketRow {
  _id: string; number: number; subject: string; category: string; team: string; priority: string; status: string;
  requesterPersonId: { _id: string; name: string; designation?: string }; assigneeName?: string; dueAt?: string; breached: boolean; createdAt: string; updatedAt: string;
}
interface Comment { _id: string; byName: string; text: string; internal: boolean; kind: 'reply' | 'note' | 'system' | 'suggestion'; at: string }
interface TicketFull extends TicketRow { description?: string; comments: Comment[]; assetId?: { tag: string; name: string; type: string } | null; firstResponseAt?: string; resolvedAt?: string }

export const CATEGORY_LABEL: Record<string, string> = { it: 'IT', facilities: 'Facilities', hr: 'HR', payroll: 'Payroll' };
const PRIORITY_COLOR: Record<string, 'gray' | 'blue' | 'amber' | 'red'> = { low: 'gray', normal: 'blue', high: 'amber', urgent: 'red' };
const PRIORITY_LABEL: Record<string, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

function dueText(t: TicketRow) {
  if (!t.dueAt || ['resolved', 'closed'].includes(t.status)) return null;
  const ms = new Date(t.dueAt).getTime() - Date.now();
  const h = Math.abs(ms) / 3600_000;
  const span = h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`;
  return ms < 0 ? { late: true, text: `${span} late` } : { late: false, text: `due in ${span}` };
}

/** Sends the /help link in notifications to the right portal. */
export function HelpRedirect() {
  const { data: s, isLoading } = useSession();
  if (isLoading) return null;
  if (!s?.user) return <Navigate to="/login?next=%2Fhelp" replace />;
  return <Navigate to={s.portal === '/company' ? '/company/helpdesk' : s.portal === '/joining' ? '/joining/help' : '/employee/help'} replace />;
}

// ======================= Support team queue =======================

export function HelpdeskQueue() {
  const { data: s } = useSession();
  const [status, setStatus] = useState<'active' | 'done'>('active');
  const [mineOnly, setMineOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const params = new URLSearchParams({ view: 'queue', status, ...(mineOnly && { mineOnly: '1' }) });
  const list = useQuery({ queryKey: ['tickets', params.toString()], queryFn: () => api.get<{ items: TicketRow[] }>(`/tickets?${params}`), refetchInterval: 15_000 });
  const stats = useQuery({ queryKey: ['ticket-stats'], queryFn: () => api.get<{ open: number; breached: number; unassigned: number; resolved30d: number; medianResolveHours: number | null; onTimePct: number | null; byCategory: Record<string, number> }>('/tickets/stats'), refetchInterval: 30_000 });
  const st = stats.data;
  const team = s?.role === 'it' ? 'IT and facilities' : s?.role === 'hr' ? 'HR and payroll' : 'IT, facilities, HR and payroll';

  return (
    <div>
      <PageHeader title="Helpdesk" subtitle={`Requests for ${team}. New tickets are routed and given a reply deadline automatically; HR questions get the matching policy suggested first.`} />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open" value={st?.open ?? '–'} hint={st ? `${st.unassigned} not picked up yet` : ' '} />
        <Stat label="Past deadline" value={st?.breached ?? '–'} tone={st?.breached ? 'bad' : 'good'} hint="Still open after the deadline" />
        <Stat label="Resolved on time" value={st?.onTimePct != null ? `${st.onTimePct}%` : '–'} hint={st ? `${st.resolved30d} resolved in 30 days` : ' '} />
        <Stat label="Typical time to resolve" value={st?.medianResolveHours != null ? `${st.medianResolveHours} h` : '–'} hint="Median, last 30 days" />
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-zinc-200 bg-surface p-0.5 text-sm">
          {(['active', 'done'] as const).map((t) => (
            <button key={t} onClick={() => setStatus(t)} className={`rounded-md px-3 py-1.5 ${status === t ? 'bg-primary text-on-primary font-medium' : 'text-zinc-600 hover:text-ink'}`}>
              {t === 'active' ? 'Open' : 'Resolved and closed'}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm text-zinc-600">
          <input type="checkbox" className="size-4 accent-[#3b6cf5]" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> Only mine
        </label>
      </div>
      <Card pad={false}>
        <TicketList list={list} showRequester onOpen={setOpen} emptyTitle={status === 'active' ? 'Nothing open' : 'Nothing resolved yet'} />
      </Card>
      <TicketDrawer id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function TicketList({ list, showRequester, onOpen, emptyTitle }: { list: { isLoading: boolean; data?: { items: TicketRow[] } }; showRequester?: boolean; onOpen: (id: string) => void; emptyTitle: string }) {
  if (list.isLoading) return <div className="space-y-3 p-5"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>;
  if (!list.data?.items.length) return <Empty title={emptyTitle} icon={<LifeBuoy size={28} />} />;
  return (
    <ul className="divide-y divide-zinc-100">
      {list.data.items.map((t) => {
        const due = dueText(t);
        return (
          <li key={t._id}>
            <button className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5 text-left hover:bg-zinc-50" onClick={() => onOpen(t._id)}>
              {showRequester && <Avatar name={t.requesterPersonId.name} size={34} />}
              <div className="min-w-56 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="tabular text-xs text-zinc-500">TKT-{t.number}</span>
                  <span className="font-medium">{t.subject}</span>
                </div>
                <div className="mt-0.5 text-sm text-zinc-500">
                  {showRequester && <>{t.requesterPersonId.name} · </>}
                  {CATEGORY_LABEL[t.category]} · {t.assigneeName ? `with ${t.assigneeName}` : 'not picked up'} · {ago(t.createdAt)}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {due && (
                  <span className={cx('flex items-center gap-1 text-xs tabular', due.late ? 'font-medium text-red-700' : 'text-zinc-500')}>
                    <AlarmClock size={13} /> {due.text}
                  </span>
                )}
                <Badge color={PRIORITY_COLOR[t.priority]}>{PRIORITY_LABEL[t.priority]}</Badge>
                <Badge color={STATUS_COLOR[t.status]}>{STATUS_LABEL[t.status]}</Badge>
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// ======================= One ticket =======================

function TicketDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ticket', id], queryFn: () => api.get<{ ticket: TicketFull; isHandler: boolean; requesterAssets: { tag: string; name: string; type: string }[] }>(`/tickets/${id}`), enabled: !!id, refetchInterval: 15_000 });
  const [text, setText] = useState('');
  const [internal, setInternal] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['ticket', id] });
    qc.invalidateQueries({ queryKey: ['tickets'] });
    qc.invalidateQueries({ queryKey: ['ticket-stats'] });
  };
  const reply = useMutation({ mutationFn: () => api.post(`/tickets/${id}/comments`, { text, internal }), onSuccess: () => { setText(''); setInternal(false); refresh(); } });
  const update = useMutation({ mutationFn: (body: Record<string, unknown>) => api.patch(`/tickets/${id}`, body), onSuccess: refresh });
  const t = q.data?.ticket;
  const handler = q.data?.isHandler;
  const closed = t && ['resolved', 'closed'].includes(t.status);
  const due = t && dueText(t);

  return (
    <Drawer open={!!id} onClose={onClose} wide title={t ? <span><span className="tabular text-zinc-500">TKT-{t.number}</span> · {t.subject}</span> : 'Ticket'}>
      {!t ? <Skeleton className="h-60" /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge color={STATUS_COLOR[t.status]}>{STATUS_LABEL[t.status]}</Badge>
            <Badge color={PRIORITY_COLOR[t.priority]}>{PRIORITY_LABEL[t.priority]} priority</Badge>
            <Badge>{CATEGORY_LABEL[t.category]}</Badge>
            {due && <span className={cx('text-xs', due.late ? 'font-medium text-red-700' : 'text-zinc-500')}>Reply {due.text}</span>}
          </div>

          {handler && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl bg-zinc-50 p-3">
              {!t.assigneeName && <Button size="sm" onClick={() => update.mutate({ assignToMe: true })}>Pick this up</Button>}
              {t.assigneeName && <span className="text-sm text-zinc-600">With {t.assigneeName}</span>}
              <Select aria-label="Priority" className="ml-auto h-8 w-32 text-sm" value={t.priority} onChange={(e) => update.mutate({ priority: e.target.value })}>
                {Object.entries(PRIORITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
              {!closed && <Button size="sm" variant="secondary" onClick={() => update.mutate({ status: 'waiting' })} disabled={t.status === 'waiting'}>Ask for reply</Button>}
              {!closed && <Button size="sm" onClick={() => update.mutate({ status: 'resolved' })}><CircleCheck size={15} /> Resolve</Button>}
              {closed && <Button size="sm" variant="secondary" onClick={() => update.mutate({ status: 'open' })}>Reopen</Button>}
            </div>
          )}

          <div className="grid gap-4 text-sm sm:grid-cols-2">
            <div className="flex items-center gap-3">
              <Avatar name={t.requesterPersonId.name} size={36} />
              <div>
                <div className="font-medium">{t.requesterPersonId.name}</div>
                <div className="text-zinc-500">{t.requesterPersonId.designation} · raised {fmtDate(t.createdAt)}</div>
              </div>
            </div>
            {(t.assetId || (handler && !!q.data?.requesterAssets.length)) && (
              <div>
                <div className="text-xs text-zinc-500">{t.assetId ? 'Device' : 'Their devices'}</div>
                <div className="mt-1 space-y-1">
                  {(t.assetId ? [t.assetId] : q.data!.requesterAssets).map((a) => (
                    <div key={a.tag} className="flex items-center gap-2">{TYPE_ICON[a.type]} <span className="tabular whitespace-nowrap text-zinc-500">{a.tag}</span> {a.name}</div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {t.description && <p className="rounded-xl border border-zinc-200 p-4 text-sm whitespace-pre-wrap">{t.description}</p>}

          <ol className="space-y-3">
            {t.comments.map((c) =>
              c.kind === 'system' ? (
                <li key={c._id} className="text-center text-xs text-zinc-500">{c.text} · {ago(c.at)}</li>
              ) : (
                <li
                  key={c._id}
                  className={cx(
                    'rounded-xl p-4 text-sm',
                    c.kind === 'suggestion' && 'border border-brand-100 bg-brand-50',
                    c.kind === 'note' && 'border border-amber-200 bg-amber-50',
                    c.kind === 'reply' && 'border border-zinc-200 bg-surface',
                  )}
                >
                  <div className="mb-1 flex items-center gap-2 text-xs text-zinc-500">
                    {c.kind === 'suggestion' ? <Lightbulb size={14} className="text-brand-600" /> : c.kind === 'note' ? <Lock size={13} className="text-amber-700" /> : null}
                    <span className="font-medium text-zinc-700">{c.kind === 'suggestion' ? 'Suggested answer' : c.byName}</span>
                    {c.kind === 'note' && <span>internal note, not shown to {t.requesterPersonId.name.split(' ')[0]}</span>}
                    <span>· {ago(c.at)}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{c.text}</p>
                </li>
              ),
            )}
          </ol>

          {t.status !== 'closed' && (
            <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) reply.mutate(); }}>
              <Textarea rows={3} aria-label="Reply" placeholder={handler ? (internal ? 'Note for the team only' : `Reply to ${t.requesterPersonId.name.split(' ')[0]}`) : 'Add a reply'} value={text} onChange={(e) => setText(e.target.value)} />
              <div className="flex flex-wrap items-center gap-3">
                {handler && (
                  <label className="flex items-center gap-2 text-sm text-zinc-600">
                    <input type="checkbox" className="size-4 accent-amber-600" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Internal note
                  </label>
                )}
                {!handler && t.status === 'resolved' && <Button type="button" size="sm" variant="secondary" onClick={() => update.mutate({ status: 'open' })}>Not fixed, reopen</Button>}
                {!handler && !closed && <Button type="button" size="sm" variant="secondary" onClick={() => update.mutate({ status: 'closed' })}>Close, no longer needed</Button>}
                <Button type="submit" size="sm" className="ml-auto" disabled={!text.trim() || reply.isPending}><Send size={14} /> {internal ? 'Add note' : 'Send'}</Button>
              </div>
            </form>
          )}
          <ErrorNote error={reply.error ?? update.error} />
        </div>
      )}
    </Drawer>
  );
}

// ======================= Employee and joiner view =======================

export function MyHelp() {
  const [status, setStatus] = useState<'active' | 'done'>('active');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: ['tickets', 'mine', status], queryFn: () => api.get<{ items: TicketRow[] }>(`/tickets?view=mine&status=${status}`), refetchInterval: 15_000 });
  const devices = useQuery({ queryKey: ['assets-me'], queryFn: () => api.get<{ items: AssetItem[] }>('/assets/me') });

  return (
    <div>
      <PageHeader title="Help" subtitle="Ask IT, HR, payroll or facilities for anything. You will see every reply here and in your notifications." actions={<Button onClick={() => setCreating(true)}><Plus size={16} /> New request</Button>} />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="mb-4 inline-flex rounded-lg border border-zinc-200 bg-surface p-0.5 text-sm">
            {(['active', 'done'] as const).map((t) => (
              <button key={t} onClick={() => setStatus(t)} className={`rounded-md px-3 py-1.5 ${status === t ? 'bg-primary text-on-primary font-medium' : 'text-zinc-600 hover:text-ink'}`}>
                {t === 'active' ? 'Open' : 'Resolved'}
              </button>
            ))}
          </div>
          <Card pad={false}>
            <TicketList list={list} onOpen={setOpen} emptyTitle={status === 'active' ? 'No open requests' : 'Nothing resolved yet'} />
          </Card>
        </div>
        <Card title="My devices">
          {devices.isLoading ? <Skeleton className="h-16" /> : !devices.data?.items.length ? (
            <p className="text-sm text-zinc-500">No company devices are recorded for you yet.</p>
          ) : (
            <ul className="space-y-3 text-sm">
              {devices.data.items.map((d) => (
                <li key={d._id} className="flex items-start gap-3">
                  <span className="mt-0.5 text-zinc-500">{TYPE_ICON[d.type]}</span>
                  <div>
                    <div className="font-medium">{d.name}</div>
                    <div className="text-xs text-zinc-500">
                      <span className="tabular">{d.tag}</span>
                      {d.status === 'reserved' ? ' · ready for your first day' : d.warrantyUntil ? ` · warranty until ${fmtDate(d.warrantyUntil)}` : ''}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <NewTicket open={creating} onClose={() => setCreating(false)} devices={(devices.data?.items ?? []).filter((d) => d.status === 'assigned')} onCreated={setOpen} />
      <TicketDrawer id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function NewTicket({ open, onClose, devices, onCreated }: { open: boolean; onClose: () => void; devices: AssetItem[]; onCreated: (id: string) => void }) {
  const qc = useQueryClient();
  const empty = { category: 'it', subject: '', description: '', priority: 'normal', assetId: '' };
  const [f, setF] = useState(empty);
  const save = useMutation({
    mutationFn: () => api.post<{ ticket: { _id: string } }>('/tickets', { ...f, assetId: f.assetId || undefined, description: f.description || undefined }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      setF(empty);
      onClose();
      onCreated(r.ticket._id);
    },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Drawer open={open} onClose={onClose} title="New request">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Who should help?">
          <Select value={f.category} onChange={set('category')}>
            <option value="it">IT: laptop, accounts, software, access</option>
            <option value="facilities">Facilities: office, access card, desk</option>
            <option value="hr">HR: leave, letters, policies, records</option>
            <option value="payroll">Payroll: salary, payslip, tax, reimbursement</option>
          </Select>
        </Field>
        <Field label="What do you need?"><Input required minLength={4} maxLength={140} placeholder="Laptop battery drains fast" value={f.subject} onChange={set('subject')} /></Field>
        <Field label="Details (optional)"><Textarea rows={4} value={f.description} onChange={set('description')} /></Field>
        {['it', 'facilities'].includes(f.category) && devices.length > 0 && (
          <Field label="Which device? (optional)">
            <Select value={f.assetId} onChange={set('assetId')}>
              <option value="">Not about a device</option>
              {devices.map((d) => <option key={d._id} value={d._id}>{d.name} ({d.tag})</option>)}
            </Select>
          </Field>
        )}
        <Field label="How urgent?" hint="Urgent means you cannot work at all.">
          <Select value={f.priority} onChange={set('priority')}>
            <option value="low">Low: whenever possible (3 days)</option>
            <option value="normal">Normal: within a day</option>
            <option value="high">High: within 8 hours</option>
            <option value="urgent">Urgent: within 4 hours</option>
          </Select>
        </Field>
        <ErrorNote error={save.error} />
        <Button type="submit" disabled={save.isPending}>Send request</Button>
      </form>
    </Drawer>
  );
}

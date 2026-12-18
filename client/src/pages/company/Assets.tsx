import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Headphones, Laptop, Monitor, Package, Plus, Search, Smartphone, CreditCard } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Avatar, Badge, Button, Card, Drawer, Empty, ErrorNote, Field, Input, PageHeader, Select, Skeleton, Stat, STATUS_COLOR, STATUS_LABEL, Table, Td, Textarea } from '../../components/ui';
import { ago, api, fmtDate, inr, todayKey } from '../../lib/api';
import { useSession } from '../../lib/auth';

type PersonRef = { _id: string; name: string; designation?: string; email?: string } | null;
export interface AssetItem {
  _id: string; tag: string; type: string; name: string; serial?: string; status: string;
  assignedTo?: PersonRef; reservedFor?: PersonRef; purchaseDate?: string; costInr?: number; warrantyUntil?: string;
  history: { action: string; at: string; byName?: string; note?: string }[];
}
interface Summary { status: Record<string, number>; types: { type: string; inStock: number; reserved: number; assigned: number; repair: number }[]; valueInr: number; warrantyEnding: number }

export const TYPE_LABEL: Record<string, string> = { laptop: 'Laptop', monitor: 'Monitor', phone: 'Phone', headset: 'Headset', access_card: 'Access card', other: 'Other' };
export const TYPE_ICON: Record<string, ReactNode> = {
  laptop: <Laptop size={16} />, monitor: <Monitor size={16} />, phone: <Smartphone size={16} />, headset: <Headphones size={16} />, access_card: <CreditCard size={16} />, other: <Package size={16} />,
};

export default function Assets() {
  const { data: s } = useSession();
  const canManage = s?.role === 'company_admin' || s?.role === 'it';
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const params = new URLSearchParams({ page: String(page), ...(status && { status }), ...(type && { type }), ...(text.trim() && { q: text.trim() }) });
  const summary = useQuery({ queryKey: ['assets-summary'], queryFn: () => api.get<Summary>('/assets/summary') });
  const list = useQuery({ queryKey: ['assets', params.toString()], queryFn: () => api.get<{ items: AssetItem[]; total: number; pages: number }>(`/assets?${params}`), placeholderData: keepPreviousData });
  const sm = summary.data;
  const laptops = sm?.types.find((t) => t.type === 'laptop');

  return (
    <div>
      <PageHeader
        title="Assets"
        subtitle="Every laptop, monitor and phone the company owns, who has it, and what happened to it. Laptops are kept aside for new joiners automatically."
        actions={canManage && <Button onClick={() => setAdding(true)}><Plus size={16} /> Add items</Button>}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="In use" value={sm?.status.assigned ?? '–'} hint={sm ? `${inr(sm.valueInr)} of equipment in total` : ' '} />
        <Stat label="Laptops in stock" value={laptops?.inStock ?? '–'} tone={laptops && laptops.inStock < 2 ? 'warn' : undefined} hint={laptops ? `${laptops.reserved} kept for joiners` : ' '} />
        <Stat label="In repair" value={sm?.status.repair ?? '–'} tone={sm?.status.repair ? 'warn' : undefined} hint=" " />
        <Stat label="Warranty ends in 60 days" value={sm?.warrantyEnding ?? '–'} hint="Plan replacements early" />
      </div>

      {sm && (
        <Card className="mb-6" title="Stock by type" pad={false}>
          <Table head={['Type', 'In stock', 'Kept for joiners', 'In use', 'In repair']}>
            {sm.types.map((t) => (
              <tr key={t.type} className="cursor-pointer hover:bg-zinc-50" onClick={() => { setType(t.type); setStatus(''); setPage(1); }}>
                <Td><span className="flex items-center gap-2 font-medium">{TYPE_ICON[t.type]}{TYPE_LABEL[t.type]}</span></Td>
                <Td className="tabular">{t.inStock}</Td>
                <Td className="tabular">{t.reserved}</Td>
                <Td className="tabular">{t.assigned}</Td>
                <Td className="tabular">{t.repair}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-60 flex-1">
          <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400" />
          <Input aria-label="Search assets" placeholder="Search by tag, model, serial or person" className="pl-9" value={text} onChange={(e) => { setText(e.target.value); setPage(1); }} />
        </div>
        <Select aria-label="Type" className="w-40" value={type} onChange={(e) => { setType(e.target.value); setPage(1); }}>
          <option value="">All types</option>
          {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select aria-label="Status" className="w-44" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All except retired</option>
          {['in_stock', 'reserved', 'assigned', 'repair', 'retired'].map((k) => <option key={k} value={k}>{STATUS_LABEL[k]}</option>)}
        </Select>
      </div>

      <Card pad={false}>
        {list.isLoading ? (
          <div className="space-y-3 p-5"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
        ) : !list.data?.items.length ? (
          <Empty title="No items match" icon={<Package size={28} />}>Try another search or filter.</Empty>
        ) : (
          <>
            <Table head={['Tag', 'Item', 'Status', 'With', 'Warranty until']}>
              {list.data.items.map((x) => {
                const who = x.assignedTo ?? x.reservedFor;
                const warrantySoon = x.warrantyUntil && x.warrantyUntil <= addDaysKey(60) && x.warrantyUntil >= todayKey();
                return (
                  <tr key={x._id} className="cursor-pointer hover:bg-zinc-50" onClick={() => setOpen(x._id)}>
                    <Td className="tabular font-medium whitespace-nowrap">{x.tag}</Td>
                    <Td><span className="flex items-center gap-2 text-zinc-700">{TYPE_ICON[x.type]}{x.name}</span></Td>
                    <Td><Badge color={STATUS_COLOR[x.status]}>{STATUS_LABEL[x.status]}</Badge></Td>
                    <Td>{who ? <span className="flex items-center gap-2"><Avatar name={who.name} size={24} />{who.name}</span> : <span className="text-zinc-400">–</span>}</Td>
                    <Td className="tabular whitespace-nowrap">{x.warrantyUntil ? <span className={warrantySoon ? 'font-medium text-amber-700' : 'text-zinc-600'}>{fmtDate(x.warrantyUntil)}</span> : <span className="text-zinc-400">–</span>}</Td>
                  </tr>
                );
              })}
            </Table>
            <div className="flex items-center justify-between border-t border-zinc-100 px-5 py-3 text-sm text-zinc-500">
              <span className="tabular">{list.data.total} items</span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button size="sm" variant="secondary" disabled={page >= list.data.pages} onClick={() => setPage(page + 1)}>Next</Button>
              </div>
            </div>
          </>
        )}
      </Card>
      <AssetDrawer id={open} onClose={() => setOpen(null)} canManage={canManage} />
      <AddAssets open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function addDaysKey(n: number) {
  const d = new Date(todayKey() + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function AssetDrawer({ id, onClose, canManage }: { id: string | null; onClose: () => void; canManage: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['asset', id], queryFn: () => api.get<{ asset: AssetItem; tickets: { _id: string; number: number; subject: string; status: string; createdAt: string }[] }>(`/assets/${id}`), enabled: !!id });
  const [personQ, setPersonQ] = useState('');
  const [personId, setPersonId] = useState('');
  const [condition, setCondition] = useState('good');
  const [note, setNote] = useState('');
  const people = useQuery({
    queryKey: ['people-pick', personQ],
    queryFn: () => api.get<{ items: { _id: string; name: string; designation?: string; status: string }[] }>(`/people?limit=8&q=${encodeURIComponent(personQ)}`),
    enabled: !!id && personQ.trim().length > 1,
  });
  const done = () => {
    setPersonQ(''); setPersonId(''); setNote('');
    qc.invalidateQueries({ queryKey: ['asset', id] });
    qc.invalidateQueries({ queryKey: ['assets'] });
    qc.invalidateQueries({ queryKey: ['assets-summary'] });
  };
  const assign = useMutation({ mutationFn: (pid: string) => api.post(`/assets/${id}/assign`, { personId: pid, note: note || undefined }), onSuccess: done });
  const ret = useMutation({ mutationFn: () => api.post(`/assets/${id}/return`, { condition, note: note || undefined }), onSuccess: done });
  const setStatus = useMutation({ mutationFn: (status: string) => api.patch(`/assets/${id}`, { status, note: note || undefined }), onSuccess: done });
  const a = q.data?.asset;
  const who = a?.assignedTo ?? a?.reservedFor;

  return (
    <Drawer open={!!id} onClose={onClose} title={a ? `${a.tag} · ${a.name}` : 'Asset'}>
      {!a ? <Skeleton className="h-40" /> : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge color={STATUS_COLOR[a.status]}>{STATUS_LABEL[a.status]}</Badge>
            <Badge>{TYPE_LABEL[a.type]}</Badge>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <Info label={a.reservedFor ? 'Kept for' : 'With'}>{who ? `${who.name}${who.designation ? `, ${who.designation}` : ''}` : 'Nobody'}</Info>
            <Info label="Serial">{a.serial ?? '–'}</Info>
            <Info label="Bought">{a.purchaseDate ? fmtDate(a.purchaseDate) : '–'}</Info>
            <Info label="Cost">{a.costInr ? inr(a.costInr) : '–'}</Info>
            <Info label="Warranty until">{a.warrantyUntil ? fmtDate(a.warrantyUntil) : '–'}</Info>
          </dl>

          {canManage && a.status !== 'retired' && (
            <div className="space-y-3 rounded-xl border border-zinc-200 p-4">
              {['in_stock', 'reserved'].includes(a.status) && (
                <>
                  <div className="text-sm font-medium">{a.status === 'reserved' ? 'Hand over now' : 'Hand over to someone'}</div>
                  {a.status === 'reserved' && a.reservedFor ? (
                    <Button size="sm" disabled={assign.isPending} onClick={() => assign.mutate(a.reservedFor!._id)}>Hand to {a.reservedFor.name}</Button>
                  ) : (
                    <>
                      <Input aria-label="Find a person" placeholder="Type a name" value={personQ} onChange={(e) => { setPersonQ(e.target.value); setPersonId(''); }} />
                      {!!people.data?.items.length && !personId && (
                        <ul className="max-h-48 overflow-auto rounded-lg border border-zinc-200 text-sm">
                          {people.data.items.map((p) => (
                            <li key={p._id}>
                              <button className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-zinc-50" onClick={() => { setPersonId(p._id); setPersonQ(p.name); }}>
                                <Avatar name={p.name} size={22} /> {p.name} <span className="text-zinc-400">{p.designation}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <Button size="sm" disabled={!personId || assign.isPending} onClick={() => assign.mutate(personId)}>Hand over</Button>
                    </>
                  )}
                </>
              )}
              {['assigned', 'reserved'].includes(a.status) && (
                <>
                  <div className="text-sm font-medium">Take it back</div>
                  <Select aria-label="Condition" value={condition} onChange={(e) => setCondition(e.target.value)}>
                    <option value="good">Good, back to stock</option>
                    <option value="needs_repair">Needs repair</option>
                    <option value="retire">Retire it</option>
                  </Select>
                  <Button size="sm" variant="secondary" disabled={ret.isPending} onClick={() => ret.mutate()}>Record return</Button>
                </>
              )}
              {['in_stock', 'repair'].includes(a.status) && (
                <div className="flex flex-wrap gap-2">
                  {a.status === 'repair' && <Button size="sm" variant="secondary" onClick={() => setStatus.mutate('in_stock')}>Back from repair</Button>}
                  {a.status === 'in_stock' && <Button size="sm" variant="secondary" onClick={() => setStatus.mutate('repair')}>Send for repair</Button>}
                  <Button size="sm" variant="secondary" onClick={() => confirm(`Retire ${a.tag}? It will leave the active list.`) && setStatus.mutate('retired')}>Retire</Button>
                </div>
              )}
              <Field label="Note (optional)"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
              <ErrorNote error={assign.error ?? ret.error ?? setStatus.error} />
            </div>
          )}

          {!!q.data?.tickets.length && (
            <div>
              <h3 className="mb-2 text-sm font-medium">Helpdesk tickets</h3>
              <ul className="space-y-1.5 text-sm">
                {q.data.tickets.map((t) => (
                  <li key={t._id} className="flex items-center gap-2">
                    <span className="tabular text-zinc-500">TKT-{t.number}</span> {t.subject} <Badge color={STATUS_COLOR[t.status]}>{STATUS_LABEL[t.status]}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="mb-2 text-sm font-medium">History</h3>
            <ol className="space-y-3 border-l border-zinc-200 pl-4 text-sm">
              {[...a.history].reverse().map((h, i) => (
                <li key={i}>
                  <div>{h.action}</div>
                  <div className="text-xs text-zinc-500">{h.byName}{h.at && ` · ${ago(h.at)}`}{h.note && ` · ${h.note}`}</div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Drawer>
  );
}

const Info = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="text-xs text-zinc-500">{label}</dt>
    <dd className="mt-0.5">{children}</dd>
  </div>
);

function AddAssets({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ type: 'laptop', name: '', serial: '', costInr: '', purchaseDate: todayKey(), warrantyYears: '3', quantity: '1' });
  const save = useMutation({
    mutationFn: () => {
      const qty = Number(f.quantity) || 1;
      const warranty = f.purchaseDate && Number(f.warrantyYears) ? `${Number(f.purchaseDate.slice(0, 4)) + Number(f.warrantyYears)}${f.purchaseDate.slice(4)}` : undefined;
      return api.post('/assets', { type: f.type, name: f.name, serial: qty === 1 && f.serial ? f.serial : undefined, costInr: f.costInr ? Number(f.costInr) : undefined, purchaseDate: f.purchaseDate || undefined, warrantyUntil: warranty, quantity: qty });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['assets'] });
      qc.invalidateQueries({ queryKey: ['assets-summary'] });
      setF({ ...f, name: '', serial: '', quantity: '1' });
      onClose();
    },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Drawer open={open} onClose={onClose} title="Add items to stock">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <Field label="Type">
          <Select value={f.type} onChange={set('type')}>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        </Field>
        <Field label="Model"><Input required minLength={2} placeholder="Dell Latitude 5450" value={f.name} onChange={set('name')} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="How many"><Input type="number" min={1} max={50} value={f.quantity} onChange={set('quantity')} /></Field>
          <Field label="Cost each (₹)"><Input type="number" min={0} value={f.costInr} onChange={set('costInr')} /></Field>
          <Field label="Bought on"><Input type="date" value={f.purchaseDate} onChange={set('purchaseDate')} /></Field>
          <Field label="Warranty (years)"><Input type="number" min={0} max={10} value={f.warrantyYears} onChange={set('warrantyYears')} /></Field>
        </div>
        {f.quantity === '1' && <Field label="Serial number (optional)"><Input value={f.serial} onChange={set('serial')} /></Field>}
        <p className="text-xs text-zinc-500">Each item gets its own tag, like AV-LAP-0312.</p>
        <ErrorNote error={save.error} />
        <Button type="submit" disabled={save.isPending}>Add {Number(f.quantity) > 1 ? `${f.quantity} items` : 'item'}</Button>
      </form>
    </Drawer>
  );
}

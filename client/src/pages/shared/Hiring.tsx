import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Briefcase, CheckCircle2, Download, ExternalLink, MapPin, Plus, RefreshCw, Send, XCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Avatar, Badge, Button, Card, Drawer, Empty, ErrorNote, Field, Input, PageHeader, Select, Skeleton, Textarea, cx } from '../../components/ui';
import { api, fmtDate, inr } from '../../lib/api';
import { useDepartments } from './People';

export const STAGE_LABEL: Record<string, string> = {
  applied: 'Applied',
  screening: 'Screening',
  shortlisted: 'Shortlisted',
  hr_interview: 'HR interview',
  tech_interview: 'Tech interview',
  selected: 'Selected',
  offer_sent: 'Offer sent',
  offer_accepted: 'Offer accepted',
  rejected: 'Not moving forward',
};
const BOARD = ['screening', 'shortlisted', 'hr_interview', 'tech_interview', 'selected', 'offer_sent', 'offer_accepted'];

interface Job { _id: string; title: string; location?: string; employmentType?: string; department?: string; status: string; total: number; byStage: Record<string, number>; mustHave: string[]; niceToHave: string[]; minYears: number; description?: string }
interface App {
  _id: string;
  stage: string;
  personId: { _id: string; name: string; email: string; phone?: string };
  score?: { total: number; passedFilters: boolean; scorer: string; breakdown: { criterion: string; points: number; max: number; evidence: string }[] };
  parsed?: { skills: string[]; years: number; noticeDays?: number; education?: string };
  history: { stage: string; at: string; byName: string; note?: string }[];
  offer?: { ctcInr: number; joiningDate: string; designation: string; status: string };
}

/** Says which requirement a candidate misses: a must-have skill, or the minimum experience. */
function gapLabel(breakdown: { criterion: string; points: number; max: number }[]) {
  const missing = breakdown.filter((b) => b.criterion.startsWith('Must have') && b.points === 0).map((b) => b.criterion.replace('Must have: ', ''));
  if (missing.length) return `No ${missing.join(', ')} found`;
  return 'Less experience than asked';
}

const scoreColor =(n = 0) => (n >= 80 ? 'green' : n >= 60 ? 'blue' : n >= 40 ? 'amber' : 'gray');

export function JobsList({ base, canCreate }: { base: string; canCreate?: boolean }) {
  const q = useQuery({ queryKey: ['jobs'], queryFn: () => api.get<{ jobs: Job[] }>('/jobs') });
  const [creating, setCreating] = useState(false);
  return (
    <div>
      <PageHeader
        title="Hiring"
        subtitle="New applications are read and scored automatically. People decide who moves forward."
        actions={
          <>
            <Link to="/careers/demo-co" target="_blank">
              <Button variant="secondary">
                Careers page <ExternalLink size={14} />
              </Button>
            </Link>
            {canCreate && (
              <Button onClick={() => setCreating(true)}>
                <Plus size={16} /> New job
              </Button>
            )}
          </>
        }
      />
      {q.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-40" />
          <Skeleton className="h-40" />
        </div>
      ) : !q.data?.jobs.length ? (
        <Card>
          <Empty title="No jobs yet" icon={<Briefcase size={28} />}>
            {canCreate ? 'Create a job and share the careers page link.' : 'Jobs where you are the hiring manager show up here.'}
          </Empty>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {q.data.jobs.map((j) => (
            <Link key={j._id} to={`${base}/${j._id}`} className="group rounded-xl border border-zinc-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold group-hover:text-brand-700">{j.title}</div>
                  <div className="mt-1 flex items-center gap-1 text-sm text-zinc-500">
                    <MapPin size={13} /> {j.location} · {j.department}
                  </div>
                </div>
                <Badge color={j.status === 'open' ? 'green' : 'gray'}>{j.status}</Badge>
              </div>
              <div className="mt-4 flex gap-1">
                {BOARD.map((s) => (
                  <div key={s} className="flex-1" title={`${STAGE_LABEL[s]}: ${j.byStage[s] ?? 0}`}>
                    <div className={cx('h-1.5 rounded-full', j.byStage[s] ? 'bg-brand-500' : 'bg-zinc-100')} style={{ opacity: j.byStage[s] ? 0.35 + Math.min(j.byStage[s], 5) * 0.13 : 1 }} />
                  </div>
                ))}
              </div>
              <div className="mt-3 flex justify-between text-sm">
                <span className="text-zinc-600">
                  <span className="tabular font-semibold text-ink">{j.total}</span> applicants
                </span>
                <span className="text-zinc-500">
                  {(j.byStage.offer_sent ?? 0) + (j.byStage.offer_accepted ?? 0)} offers · {j.byStage.rejected ?? 0} closed
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
      {creating && <NewJob onClose={() => setCreating(false)} />}
    </div>
  );
}

function NewJob({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const depts = useDepartments();
  const [f, setF] = useState({ title: '', departmentId: '', location: '', description: '', mustHave: '', niceToHave: '', minYears: 2 });
  const create = useMutation({
    mutationFn: () =>
      api.post('/jobs', {
        ...f,
        departmentId: f.departmentId || undefined,
        mustHave: f.mustHave.split(',').map((s) => s.trim()).filter(Boolean),
        niceToHave: f.niceToHave.split(',').map((s) => s.trim()).filter(Boolean),
        minYears: Number(f.minYears),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['jobs'] });
      onClose();
    },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Drawer open onClose={onClose} title="New job">
      <form
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label="Job title">
          <Input required value={f.title} onChange={set('title')} placeholder="e.g. Backend Developer" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Department">
            <Select value={f.departmentId} onChange={set('departmentId')}>
              <option value="">Choose…</option>
              {depts.data?.departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Location">
            <Input value={f.location} onChange={set('location')} placeholder="Bengaluru" />
          </Field>
        </div>
        <Field label="Must-have skills" hint="Comma separated. Candidates missing one are flagged, never auto-rejected.">
          <Input value={f.mustHave} onChange={set('mustHave')} placeholder="Node.js, MongoDB" />
        </Field>
        <Field label="Nice-to-have skills" hint="Comma separated.">
          <Input value={f.niceToHave} onChange={set('niceToHave')} placeholder="AWS, Docker" />
        </Field>
        <Field label="Minimum years of experience">
          <Input type="number" min={0} max={40} value={f.minYears} onChange={set('minYears')} />
        </Field>
        <Field label="Description">
          <Textarea rows={4} value={f.description} onChange={set('description')} />
        </Field>
        <ErrorNote error={create.error} />
        <Button disabled={create.isPending} className="w-full">
          Publish job
        </Button>
      </form>
    </Drawer>
  );
}

export function JobPipeline({ base }: { base: string }) {
  const { id } = useParams();
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['job', id], queryFn: () => api.get<{ job: Job; applications: App[]; canEdit: boolean }>(`/jobs/${id}`), refetchInterval: 10_000 });
  if (q.isLoading) return <Skeleton className="h-96" />;
  if (!q.data) return <ErrorNote error={q.error} />;
  const { job, applications, canEdit } = q.data;
  const rejected = applications.filter((a) => a.stage === 'rejected');
  return (
    <div>
      <Link to={base} className="mb-3 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-ink">
        <ArrowLeft size={15} /> All jobs
      </Link>
      <PageHeader
        title={job.title}
        subtitle={
          <span>
            {job.location} · {job.minYears}+ years · Must have: {job.mustHave.join(', ')}
          </span>
        }
      />
      <div className="-mx-4 overflow-x-auto px-4 pb-4 lg:-mx-8 lg:px-8">
        <div className="flex min-w-max gap-3">
          {BOARD.map((stage) => {
            const items = applications.filter((a) => a.stage === stage || (stage === 'screening' && a.stage === 'applied'));
            return (
              <div key={stage} className="w-64 shrink-0 rounded-xl bg-zinc-100/70 p-2">
                <div className="flex items-center justify-between px-2 py-1.5 text-[13px] font-medium text-zinc-600">
                  {STAGE_LABEL[stage]} <span className="tabular text-zinc-400">{items.length}</span>
                </div>
                <div className="space-y-2">
                  {items.map((a) => (
                    <button key={a._id} onClick={() => setOpen(a._id)} className="block w-full rounded-lg border border-zinc-200/80 bg-white p-3 text-left shadow-xs transition-shadow hover:shadow-md">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{a.personId.name}</div>
                          <div className="mt-0.5 text-xs text-zinc-500">
                            {a.parsed?.years ?? 0} yrs{a.parsed?.noticeDays != null && ` · ${a.parsed.noticeDays}d notice`}
                          </div>
                        </div>
                        {a.score && <Badge color={scoreColor(a.score.total)}>{a.score.total}</Badge>}
                      </div>
                      {a.score && !a.score.passedFilters && <div className="mt-2 text-[11px] text-amber-700">{gapLabel(a.score.breakdown)}</div>}
                    </button>
                  ))}
                  {!items.length && <div className="px-2 py-4 text-center text-xs text-zinc-400">Empty</div>}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {!!rejected.length && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-zinc-500">{rejected.length} not moving forward</summary>
          <div className="mt-2 flex flex-wrap gap-2">
            {rejected.map((a) => (
              <button key={a._id} onClick={() => setOpen(a._id)} className="rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs hover:bg-zinc-50">
                {a.personId.name} · {a.score?.total}
              </button>
            ))}
          </div>
        </details>
      )}
      {open && <ApplicationDrawer id={open} canEdit={canEdit} onClose={() => setOpen(null)} jobId={job._id} jobTitle={job.title} />}
    </div>
  );
}

function ApplicationDrawer({ id, canEdit, onClose, jobId, jobTitle }: { id: string; canEdit: boolean; onClose: () => void; jobId: string; jobTitle: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['application', id], queryFn: () => api.get<{ application: App & { resumeText: string }; resumeFile?: { fileName: string; size: number } | null }>(`/applications/${id}`) });
  const [stage, setStage] = useState('');
  const [note, setNote] = useState('');
  const [offer, setOffer] = useState({ ctcInr: 1200000, joiningDate: '', designation: jobTitle });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['application', id] });
    qc.invalidateQueries({ queryKey: ['job', jobId] });
    qc.invalidateQueries({ queryKey: ['jobs'] });
  };
  const move = useMutation({ mutationFn: () => api.post(`/applications/${id}/move`, { stage, note: note || undefined }), onSuccess: () => (setNote(''), refresh()) });
  const sendOffer = useMutation({ mutationFn: () => api.post(`/applications/${id}/offer`, { ...offer, ctcInr: Number(offer.ctcInr) }), onSuccess: refresh });
  const rescore = useMutation({ mutationFn: () => api.post(`/applications/${id}/rescore`), onSuccess: refresh });
  const a = q.data?.application;

  return (
    <Drawer open onClose={onClose} title={a?.personId.name ?? 'Application'} wide>
      {!a ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-6">
          <div className="flex items-center gap-4">
            <Avatar name={a.personId.name} size={48} />
            <div className="flex-1">
              <div className="font-semibold">{a.personId.name}</div>
              <div className="text-sm text-zinc-500">
                {a.personId.email}
                {a.personId.phone && ` · ${a.personId.phone}`}
              </div>
            </div>
            <Badge color="blue">{STAGE_LABEL[a.stage]}</Badge>
          </div>

          {a.score && (
            <Card
              title={
                <span className="flex items-center gap-2">
                  Match score <Badge color={scoreColor(a.score.total)}>{a.score.total}/100</Badge>
                </span>
              }
              action={
                canEdit && (
                  <Button variant="ghost" size="sm" onClick={() => rescore.mutate()}>
                    <RefreshCw size={14} /> Re-score
                  </Button>
                )
              }
            >
              <p className="mb-3 text-xs text-zinc-500">Each point comes with the line from the resume that earned it. The score sorts the list; it never rejects anyone.</p>
              <ul className="space-y-2.5">
                {a.score.breakdown.map((b, i) => (
                  <li key={i} className="flex gap-3 text-sm">
                    {b.points > 0 ? <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-600" /> : <XCircle size={17} className="mt-0.5 shrink-0 text-zinc-300" />}
                    <div className="min-w-0 flex-1">
                      <div className="flex justify-between gap-2">
                        <span className="font-medium">{b.criterion}</span>
                        <span className="tabular text-zinc-500">
                          {b.points}/{b.max}
                        </span>
                      </div>
                      <div className={cx('mt-0.5 text-xs', b.points > 0 ? 'text-zinc-600' : 'text-zinc-400')}>{b.points > 0 ? `“${b.evidence}”` : b.evidence}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {a.parsed && (
            <div>
              <div className="mb-2 text-xs font-medium tracking-wide text-zinc-500 uppercase">Read from resume</div>
              <div className="flex flex-wrap gap-1.5">
                {a.parsed.skills.map((s) => (
                  <Badge key={s}>{s}</Badge>
                ))}
              </div>
              <div className="mt-2 text-sm text-zinc-600">
                {a.parsed.years} years experience{a.parsed.education && ` · ${a.parsed.education}`}
                {a.parsed.noticeDays != null && ` · ${a.parsed.noticeDays} days notice`}
              </div>
            </div>
          )}

          {a.offer && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-4 text-sm">
              <div className="font-medium">
                Offer {a.offer.status}: {a.offer.designation}
              </div>
              <div className="mt-1 text-zinc-600">
                {inr(a.offer.ctcInr)} per year · joining {fmtDate(a.offer.joiningDate)}
              </div>
            </div>
          )}

          {canEdit && !['offer_sent', 'offer_accepted'].includes(a.stage) && (
            <Card title="Move candidate">
              <div className="flex flex-wrap gap-2">
                <Select className="w-52" value={stage} onChange={(e) => setStage(e.target.value)} aria-label="Stage">
                  <option value="">Choose stage…</option>
                  {['screening', 'shortlisted', 'hr_interview', 'tech_interview', 'selected', 'rejected'].filter((s) => s !== a.stage).map((s) => (
                    <option key={s} value={s}>
                      {STAGE_LABEL[s]}
                    </option>
                  ))}
                </Select>
                <Input className="min-w-40 flex-1" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
                <Button disabled={!stage || move.isPending} onClick={() => move.mutate()}>
                  Move
                </Button>
              </div>
              <p className="mt-2 text-xs text-zinc-500">The candidate is told automatically.</p>
              <ErrorNote error={move.error} />
            </Card>
          )}

          {canEdit && ['shortlisted', 'hr_interview', 'tech_interview', 'selected'].includes(a.stage) && (
            <Card title="Send offer">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Yearly CTC (₹)">
                  <Input type="number" value={offer.ctcInr} onChange={(e) => setOffer({ ...offer, ctcInr: Number(e.target.value) })} />
                </Field>
                <Field label="Joining date">
                  <Input type="date" value={offer.joiningDate} onChange={(e) => setOffer({ ...offer, joiningDate: e.target.value })} />
                </Field>
                <Field label="Designation">
                  <Input value={offer.designation} onChange={(e) => setOffer({ ...offer, designation: e.target.value })} />
                </Field>
              </div>
              <ErrorNote error={sendOffer.error} />
              <Button className="mt-3" disabled={!offer.joiningDate || sendOffer.isPending} onClick={() => sendOffer.mutate()}>
                <Send size={15} /> Send offer
              </Button>
              <p className="mt-2 text-xs text-zinc-500">When the candidate accepts, onboarding starts on its own: joining plan, IT and HR tasks, manager heads-up.</p>
            </Card>
          )}

          <div>
            <div className="mb-2 text-xs font-medium tracking-wide text-zinc-500 uppercase">History</div>
            <ol className="space-y-2 border-l border-zinc-200 pl-4">
              {a.history.map((h, i) => (
                <li key={i} className="text-sm">
                  <span className="font-medium">{STAGE_LABEL[h.stage] ?? h.stage}</span> <span className="text-zinc-500">· {h.byName} · {fmtDate(h.at)}</span>
                  {h.note && <div className="text-xs text-zinc-500">{h.note}</div>}
                </li>
              ))}
            </ol>
          </div>

          {q.data?.resumeFile && (
            <a href={`/api/applications/${id}/resume-file`} className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-sm hover:bg-zinc-50">
              <Download size={15} /> Download original CV <span className="text-zinc-400">{q.data.resumeFile.fileName} · {Math.max(1, Math.round(q.data.resumeFile.size / 1024))} KB</span>
            </a>
          )}
          <details>
            <summary className="cursor-pointer text-sm text-zinc-500">Full resume</summary>
            <pre className="mt-2 rounded-lg bg-zinc-50 p-4 font-sans text-xs leading-relaxed whitespace-pre-wrap text-zinc-700">{a.resumeText}</pre>
          </details>
        </div>
      )}
    </Drawer>
  );
}

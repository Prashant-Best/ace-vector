import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, Briefcase, CheckCircle2, FileText, MapPin, Upload, X } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Logo } from '../../components/Logo';
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Skeleton, Textarea, ThemeSwitch } from '../../components/ui';
import { api } from '../../lib/api';

interface PubJob { _id: string; title: string; location?: string; employmentType?: string; department?: string; minYears?: number; description?: string; mustHave?: string[]; niceToHave?: string[] }

function Shell({ org, children }: { org?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-zinc-200/70 bg-surface">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-5">
          <span className="font-semibold">{org ?? ' '}</span>
          <div className="flex items-center gap-3">
            <ThemeSwitch />
            <Link to="/login" className="text-sm text-zinc-600 hover:text-ink">
              Candidate sign in
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-10">{children}</main>
      <footer className="mx-auto max-w-4xl px-5 pb-10 text-xs text-zinc-400">
        Hiring powered by{' '}
        <Link to="/" className="inline-block align-middle">
          <span className="scale-75 opacity-70">
            <Logo />
          </span>
        </Link>
      </footer>
    </div>
  );
}

export function CareersList() {
  const { slug } = useParams();
  const q = useQuery({ queryKey: ['public-jobs', slug], queryFn: () => api.get<{ org: { name: string }; jobs: PubJob[] }>(`/public/orgs/${slug}/jobs`) });
  return (
    <Shell org={q.data?.org.name}>
      <h1 className="text-3xl font-semibold tracking-tight">Open roles</h1>
      <p className="mt-2 text-zinc-600">Apply in two minutes. You'll get updates by email and can track your application any time.</p>
      <div className="mt-8 space-y-3">
        {q.isLoading && <Skeleton className="h-20" />}
        <ErrorNote error={q.error} />
        {q.data && !q.data.jobs.length && (
          <Card>
            <Empty title="No open roles right now" icon={<Briefcase size={28} />} />
          </Card>
        )}
        {q.data?.jobs.map((j) => (
          <Link key={j._id} to={`/careers/${slug}/${j._id}`} className="group flex items-center gap-4 rounded-xl border border-zinc-200 bg-surface p-5 transition-shadow hover:shadow-md">
            <div className="flex-1">
              <div className="font-semibold group-hover:text-brand-700">{j.title}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-zinc-500">
                <span className="inline-flex items-center gap-1">
                  <MapPin size={13} /> {j.location}
                </span>
                {j.department && <span>{j.department}</span>}
                {j.minYears ? <span>{j.minYears}+ years</span> : null}
              </div>
            </div>
            <ArrowRight size={18} className="text-zinc-400 transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>
    </Shell>
  );
}

export function CareersJob() {
  const { slug, jobId } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['public-job', jobId], queryFn: () => api.get<{ org: { name: string }; job: PubJob }>(`/public/orgs/${slug}/jobs/${jobId}`) });
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '', resumeText: '' });
  const [cv, setCv] = useState<{ fileId: string; fileName: string; warning?: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const readCv = useMutation({
    mutationFn: (file: File) => {
      if (file.size > 2 * 1024 * 1024) throw new Error('The file is larger than 2 MB');
      return api.upload<{ fileId: string; fileName: string; text: string; warning?: string }>(`/public/orgs/${slug}/resume`, file);
    },
    onSuccess: (r) => {
      setCv({ fileId: r.fileId, fileName: r.fileName, warning: r.warning });
      setF((x) => ({ ...x, resumeText: r.text }));
    },
  });
  const apply = useMutation({
    mutationFn: () => api.post<{ portal: string }>(`/public/orgs/${slug}/jobs/${jobId}/apply`, { ...f, phone: f.phone || undefined, resumeFileId: cv?.fileId }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ['session'] });
      nav(r.portal);
    },
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const j = q.data?.job;

  return (
    <Shell org={q.data?.org.name}>
      <Link to={`/careers/${slug}`} className="mb-4 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-ink">
        <ArrowLeft size={15} /> All roles
      </Link>
      {!j ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{j.title}</h1>
            <div className="mt-2 flex flex-wrap gap-2 text-sm text-zinc-500">
              <span className="inline-flex items-center gap-1">
                <MapPin size={13} /> {j.location}
              </span>
              {j.employmentType && <span>· {j.employmentType}</span>}
              {j.minYears ? <span>· {j.minYears}+ years</span> : null}
            </div>
            {j.description && <p className="mt-5 text-sm leading-relaxed whitespace-pre-line text-zinc-700">{j.description}</p>}
            {!!j.mustHave?.length && (
              <div className="mt-5">
                <div className="text-sm font-medium">You'll need</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {j.mustHave.map((s) => (
                    <Badge key={s} color="blue">
                      {s}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            {!!j.niceToHave?.length && (
              <div className="mt-4">
                <div className="text-sm font-medium">Nice to have</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {j.niceToHave.map((s) => (
                    <Badge key={s}>{s}</Badge>
                  ))}
                </div>
              </div>
            )}
            <div className="mt-6 space-y-2 text-sm text-zinc-600">
              {['A person reviews every application.', "You'll hear back at every stage.", 'Track everything from your candidate page.'].map((t) => (
                <div key={t} className="flex gap-2">
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" /> {t}
                </div>
              ))}
            </div>
          </div>
          <Card title="Apply">
            <form
              className="space-y-4"
              onSubmit={(e: FormEvent) => {
                e.preventDefault();
                apply.mutate();
              }}
            >
              <Field label="Full name">
                <Input required autoComplete="name" value={f.name} onChange={set('name')} />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Email">
                  <Input required type="email" autoComplete="email" value={f.email} onChange={set('email')} />
                </Field>
                <Field label="Phone (optional)">
                  <Input type="tel" autoComplete="tel" value={f.phone} onChange={set('phone')} />
                </Field>
              </div>
              <Field label="Create a password" hint="At least 8 characters. Used to track your application.">
                <Input required type="password" minLength={8} autoComplete="new-password" value={f.password} onChange={set('password')} />
              </Field>
              <div>
                <div className="mb-1.5 text-sm font-medium">Resume</div>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) readCv.mutate(file);
                    e.target.value = '';
                  }}
                />
                {cv ? (
                  <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm">
                    <FileText size={16} className="shrink-0 text-brand-600" />
                    <span className="min-w-0 flex-1 truncate">{cv.fileName}</span>
                    <button type="button" className="text-zinc-500 hover:text-ink" onClick={() => fileInput.current?.click()}>Replace</button>
                    <button type="button" aria-label="Remove file" className="text-zinc-400 hover:text-ink" onClick={() => { setCv(null); setF((x) => ({ ...x, resumeText: '' })); }}><X size={15} /></button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={readCv.isPending}
                    onClick={() => fileInput.current?.click()}
                    className="flex w-full flex-col items-center gap-1 rounded-lg border border-dashed border-zinc-300 px-4 py-5 text-sm text-zinc-600 hover:border-brand-400 hover:bg-brand-50/40"
                  >
                    <Upload size={18} className="text-zinc-400" />
                    <span className="font-medium text-ink">{readCv.isPending ? 'Reading your CV…' : 'Upload your CV'}</span>
                    <span className="text-xs">PDF or Word (.docx), up to 2 MB</span>
                  </button>
                )}
                <ErrorNote error={readCv.error} />
                {cv?.warning && <p className="mt-2 text-xs text-amber-700">{cv.warning}</p>}
              </div>
              <Field label={cv ? 'Text we read from your CV' : 'Or paste your resume text'} hint={cv ? 'Check it and fix anything that came out wrong. This is what gets matched to the role.' : 'Experience, skills, education and notice period.'}>
                <Textarea required minLength={80} rows={cv ? 7 : 6} value={f.resumeText} onChange={set('resumeText')} />
              </Field>
              <ErrorNote error={apply.error} />
              <Button className="w-full" disabled={apply.isPending}>
                {apply.isPending ? 'Sending…' : 'Send application'}
              </Button>
            </form>
          </Card>
        </div>
      )}
    </Shell>
  );
}

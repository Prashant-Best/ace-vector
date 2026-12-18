import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Briefcase, Check, PartyPopper } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Empty, ErrorNote, PageHeader, Skeleton, cx } from '../../components/ui';
import { api, fmtDate, inr } from '../../lib/api';
import { STAGE_LABEL } from '../shared/Hiring';

interface CApp { _id: string; stage: string; jobId: { title: string; location?: string }; history: { stage: string; at: string; note?: string }[]; offer?: { ctcInr: number; joiningDate: string; designation: string; status: string }; createdAt: string }

const STEPS = ['applied', 'screening', 'shortlisted', 'hr_interview', 'tech_interview', 'selected', 'offer_sent', 'offer_accepted'];
// Candidates see a simpler path than recruiters.
const SIMPLE = [
  { label: 'Applied', upTo: 'applied' },
  { label: 'Under review', upTo: 'shortlisted' },
  { label: 'Interviews', upTo: 'tech_interview' },
  { label: 'Offer', upTo: 'offer_accepted' },
];

export default function Candidate() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['candidate-apps'], queryFn: () => api.get<{ applications: CApp[] }>('/candidate/applications'), refetchInterval: 15_000 });
  const respond = useMutation({
    mutationFn: ({ id, accept }: { id: string; accept: boolean }) => api.post(`/candidate/applications/${id}/offer`, { accept }),
    onSuccess: async (_d, v) => {
      await qc.invalidateQueries({ queryKey: ['candidate-apps'] });
      if (v.accept) {
        // The onboarding automation turns the candidate into a joiner within a couple of seconds.
        setTimeout(async () => {
          await qc.invalidateQueries({ queryKey: ['session'] });
          nav('/joining');
        }, 2500);
      }
    },
  });

  return (
    <div>
      <PageHeader title="My applications" subtitle="We update this page as soon as anything changes." />
      <ErrorNote error={respond.error} />
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : !q.data?.applications.length ? (
        <Card>
          <Empty title="No applications yet" icon={<Briefcase size={28} />} />
        </Card>
      ) : (
        <div className="space-y-4">
          {q.data.applications.map((a) => {
            const idx = STEPS.indexOf(a.stage);
            const closed = a.stage === 'rejected';
            return (
              <Card key={a._id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-lg font-semibold">{a.jobId.title}</div>
                    <div className="text-sm text-zinc-500">
                      {a.jobId.location} · applied {fmtDate(a.createdAt)}
                    </div>
                  </div>
                  <Badge color={closed ? 'gray' : a.stage === 'offer_accepted' ? 'green' : 'blue'}>{closed ? 'Closed' : STAGE_LABEL[a.stage]}</Badge>
                </div>
                {!closed && (
                  <ol className="mt-5 grid grid-cols-4 gap-2">
                    {SIMPLE.map((s, i) => {
                      const start = i === 0 ? 0 : STEPS.indexOf(SIMPLE[i - 1].upTo) + 1;
                      const done = idx > STEPS.indexOf(s.upTo) || (s.upTo === 'offer_accepted' && a.stage === 'offer_accepted');
                      const current = !done && idx >= start;
                      return (
                        <li key={s.label}>
                          <div className={cx('h-1.5 rounded-full', done ? 'bg-emerald-600' : current ? 'bg-brand-500' : 'bg-zinc-200')} />
                          <div className={cx('mt-2 flex items-center gap-1 text-xs', done || current ? 'font-medium text-ink' : 'text-zinc-400')}>
                            {done && <Check size={12} className="text-emerald-600" />}
                            {s.label}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
                {closed && <p className="mt-4 text-sm text-zinc-600">Thank you for your time. The team has decided not to move forward with this application. We'll keep your details for future roles.</p>}

                {a.offer?.status === 'sent' && (
                  <div className="rise mt-5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-5">
                    <div className="flex items-center gap-2 font-semibold text-emerald-900">
                      <PartyPopper size={18} /> You have an offer
                    </div>
                    <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                      <div>
                        <dt className="text-xs text-emerald-800/70">Role</dt>
                        <dd className="font-medium">{a.offer.designation}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-emerald-800/70">Yearly CTC</dt>
                        <dd className="tabular font-medium">{inr(a.offer.ctcInr)}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-emerald-800/70">Joining date</dt>
                        <dd className="font-medium">{fmtDate(a.offer.joiningDate)}</dd>
                      </div>
                    </dl>
                    <div className="mt-4 flex gap-2">
                      <Button onClick={() => respond.mutate({ id: a._id, accept: true })} disabled={respond.isPending}>
                        Accept offer
                      </Button>
                      <Button variant="secondary" onClick={() => confirm('Decline this offer?') && respond.mutate({ id: a._id, accept: false })} disabled={respond.isPending}>
                        Decline
                      </Button>
                      <a href={`/api/candidate/applications/${a._id}/offer-letter.pdf`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center rounded-lg px-3 text-sm font-medium text-zinc-600 hover:bg-zinc-100 hover:text-ink">
                        Offer letter (PDF)
                      </a>
                    </div>
                  </div>
                )}
                {a.stage === 'offer_accepted' && (
                  <div className="mt-5 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                    Offer accepted. Your joining plan is being prepared{respond.isSuccess ? ', taking you there now…' : '.'}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

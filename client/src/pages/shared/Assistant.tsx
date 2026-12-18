import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowUp, FileText, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Badge, Card, PageHeader } from '../../components/ui';
import { api, inr } from '../../lib/api';

interface Answer { answer: string; sources: { title: string; heading: string }[]; mode: 'demo' | 'claude' | 'cache'; costUsd: number; estimatedClaudeCostUsd: number; usedThisMonth: number; limit: number; live: boolean }
interface Msg { q: string; a?: Answer; error?: string }

const SUGGESTIONS = ['How many sick leaves do we get?', 'How many casual leave days do I have left?', 'What time does office start and when am I late?', 'What is the notice period?', 'Can I work from home?', 'What is the hotel limit for travel?'];

/** Renders **bold** and line breaks from the assistant's plain-text answer. */
function Rich({ text }: { text: string }) {
  return (
    <div className="space-y-2 text-sm leading-relaxed text-zinc-800">
      {text.split('\n\n').map((para, i) => (
        <p key={i} className="whitespace-pre-line">
          {para.split(/(\*\*[^*]+\*\*)/g).map((part, j) => (part.startsWith('**') ? <strong key={j} className="font-semibold text-ink">{part.slice(2, -2)}</strong> : part))}
        </p>
      ))}
    </div>
  );
}

export default function Assistant({ compact }: { compact?: boolean }) {
  const status = useQuery({ queryKey: ['assistant-status'], queryFn: () => api.get<{ live: boolean; model: string; policies: { title: string; audience: string }[] }>('/assistant/status') });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const ask = useMutation({
    mutationFn: (question: string) => api.post<Answer>('/assistant/ask', { question }),
    onMutate: (question) => setMsgs((m) => [...m, { q: question }]),
    onSuccess: (a) => setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, a } : x))),
    onError: (e) => setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? { ...x, error: (e as Error).message } : x))),
  });
  useEffect(() => {
    if (msgs.length) end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [msgs]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (q.trim().length < 3 || ask.isPending) return;
    ask.mutate(q.trim());
    setQ('');
  };
  const last = [...msgs].reverse().find((m) => m.a)?.a;

  return (
    <div>
      {!compact && (
        <PageHeader
          title="HR assistant"
          subtitle="Answers from your company's policies. You only see policies your role is allowed to read."
          actions={status.data && <Badge color={status.data.live ? 'green' : 'amber'}>{status.data.live ? 'Claude Opus 5.5 connected' : 'Demo mode: search only, no AI cost'}</Badge>}
        />
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <Card pad={false} className="flex min-h-[32rem] flex-col">
          <div className="flex-1 space-y-6 overflow-y-auto p-5">
            {!msgs.length && (
              <div className="py-8 text-center">
                <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
                  <Sparkles size={20} />
                </span>
                <p className="mt-3 text-sm font-medium">Ask anything about leave, attendance, travel or joining</p>
                <div className="mx-auto mt-5 flex max-w-xl flex-wrap justify-center gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button key={s} onClick={() => ask.mutate(s)} className="rounded-full border border-zinc-200 bg-surface px-3 py-1.5 text-[13px] text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className="space-y-3">
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-on-primary">{m.q}</div>
                </div>
                {!m.a && !m.error && <div className="text-sm text-zinc-400">Looking through your policies…</div>}
                {m.error && <div className="text-sm text-red-600">{m.error}</div>}
                {m.a && (
                  <div className="rise max-w-[90%] rounded-2xl rounded-bl-md border border-zinc-200 bg-zinc-50/60 px-4 py-3">
                    <Rich text={m.a.answer} />
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-200/70 pt-2.5">
                      {m.a.sources.map((s, j) => (
                        <span key={j} className="inline-flex items-center gap-1 text-xs text-zinc-500">
                          <FileText size={12} /> {s.title} · {s.heading}
                        </span>
                      ))}
                      <span className="ml-auto">
                        {m.a.mode === 'cache' ? <Badge color="green">Reused answer · ₹0</Badge> : m.a.mode === 'claude' ? <Badge color="blue">Claude · {inr(m.a.costUsd * 94.5, 2)}</Badge> : <Badge color="gray">Demo · with Opus ≈ {inr(m.a.estimatedClaudeCostUsd * 94.5, 2)}</Badge>}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ))}
            <div ref={end} />
          </div>
          <form onSubmit={submit} className="flex items-center gap-2 border-t border-zinc-100 p-3">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Ask a question…"
              maxLength={500}
              className="h-11 flex-1 rounded-xl border border-zinc-200 bg-surface px-4 text-sm focus:border-brand-500 focus:ring-3 focus:ring-brand-500/15 focus:outline-none"
              aria-label="Your question"
            />
            <button disabled={q.trim().length < 3 || ask.isPending} className="grid h-11 w-11 place-items-center rounded-xl bg-primary text-on-primary transition-opacity disabled:opacity-40" aria-label="Ask">
              <ArrowUp size={18} />
            </button>
          </form>
        </Card>
        <div className="space-y-4">
          <Card title="Policies I can read">
            <ul className="space-y-2 text-sm">
              {status.data?.policies.map((p) => (
                <li key={p.title} className="flex items-start gap-2">
                  <FileText size={14} className="mt-0.5 shrink-0 text-zinc-400" />
                  <span>
                    {p.title}
                    {p.audience !== 'everyone' && !/only/i.test(p.title) && <span className="ml-1 text-xs text-zinc-500">({p.audience} only)</span>}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
          {last && (
            <Card title="This month">
              <div className="text-sm text-zinc-600">
                <span className="tabular font-semibold text-ink">{last.usedThisMonth}</span> of {last.limit} questions used. Reused answers don't count.
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

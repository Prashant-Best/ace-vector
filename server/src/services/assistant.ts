import Anthropic from '@anthropic-ai/sdk';
import type { Types } from 'mongoose';
import type { AuthContext } from '../auth/session.js';
import { config } from '../config.js';
import { LeaveBalance, LeaveType, Person } from '../models/people.js';
import { AiCache, AiLog, CostSettings, PolicyDoc } from '../models/ops.js';
import { meter } from './metering.js';

/**
 * HR assistant with permission-aware retrieval.
 * - Retrieval is local and free: a small BM25 search over the company's policy sections the asker may read.
 * - Answers come from Claude when ANTHROPIC_API_KEY is set; otherwise demo mode returns the matched policy text.
 * - Same question + same access level = answer reused from cache (no AI cost).
 */

const MODEL = 'claude-opus-5-5';
const STOP = new Set('a an the is are was were be to of in on for and or i my me we our you your it this that what how do does can much many with at by from as when which who will would should'.split(' '));

const tokenize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map((w) => w.replace(/(ies)$/, 'y').replace(/(s)$/, ''));

export const normalizeQuestion = (q: string) => tokenize(q).join(' ');

function scopeFor(role: string) {
  if (role === 'company_admin' || role === 'hr') return 'hr';
  if (role === 'manager') return 'managers';
  return 'everyone';
}
const AUDIENCES: Record<string, string[]> = {
  everyone: ['everyone'],
  managers: ['everyone', 'managers'],
  hr: ['everyone', 'managers', 'hr'],
};

export interface Chunk { title: string; heading: string; text: string }

export async function retrieve(orgId: Types.ObjectId, scope: string, question: string, k = 3): Promise<Chunk[]> {
  const docs = await PolicyDoc.find({ orgId, audience: { $in: AUDIENCES[scope] as ('everyone' | 'managers' | 'hr')[] } }).lean();
  const chunks: (Chunk & { terms: string[] })[] = docs.flatMap((d) =>
    (d.sections ?? []).map((s) => ({
      title: d.title,
      heading: s.heading ?? '',
      text: s.text ?? '',
      terms: tokenize(`${d.title} ${s.heading} ${s.heading} ${s.text}`),
    })),
  );
  if (!chunks.length) return [];
  const q = [...new Set(tokenize(question))];
  const N = chunks.length;
  const avgLen = chunks.reduce((a, c) => a + c.terms.length, 0) / N;
  const df = new Map<string, number>();
  for (const t of q) df.set(t, chunks.filter((c) => c.terms.includes(t)).length);
  const scored = chunks.map((c) => {
    let s = 0;
    for (const t of q) {
      const tf = c.terms.filter((x) => x === t).length;
      if (!tf) continue;
      const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      s += idf * ((tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (c.terms.length / avgLen))));
    }
    return { c, s };
  });
  return scored
    .filter((x) => x.s > 0.5)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map(({ c }) => ({ title: c.title, heading: c.heading, text: c.text }));
}

/** Personal facts the assistant may use: only the asker's own data. */
async function personalFacts(a: AuthContext) {
  if (!a.personId || !a.orgId) return '';
  const year = new Date().getFullYear();
  const [person, balances, types] = await Promise.all([
    Person.findById(a.personId).lean(),
    LeaveBalance.find({ orgId: a.orgId, personId: a.personId, year }).lean(),
    LeaveType.find({ orgId: a.orgId }).lean(),
  ]);
  const lines = balances.map((b) => {
    const t = types.find((x) => x._id.equals(b.typeId));
    return b.allowed == null ? `${t?.name}: ${b.used} used (no fixed limit)` : `${t?.name}: ${b.allowed - b.used} of ${b.allowed} days left`;
  });
  return [`Name: ${person?.name}`, person?.designation ? `Designation: ${person.designation}` : '', ...lines].filter(Boolean).join('\n');
}

const isPersonal = (q: string) => /\b(my|i|me|mine)\b/i.test(q) && /(leave|balance|holiday|days? left|casual|sick|earned)/i.test(q);

const SYSTEM = `You are the HR assistant inside Ace Vector, a company's HR platform.
Answer employees' questions using ONLY the policy extracts and personal facts provided in the message.
If the extracts do not answer the question, say so plainly and suggest raising an HR ticket.
Keep answers short: 2-5 sentences or a short list. Name the policy section you used.
Never reveal information about other employees. Never invent numbers.`;

export interface AssistantAnswer {
  answer: string;
  sources: { title: string; heading: string }[];
  mode: 'demo' | 'claude' | 'cache';
  costUsd: number;
  estimatedClaudeCostUsd: number;
}

export async function ask(a: AuthContext & { orgId: Types.ObjectId; role: string }, question: string): Promise<AssistantAnswer> {
  const scope = scopeFor(a.role);
  // Cache key includes the answer mode, so demo answers are never reused once Claude is switched on.
  const cacheScope = `${scope}:${config.anthropicKey ? 'claude' : 'demo'}`;
  const settings = (await CostSettings.findOne({ key: 'main' }).lean()) ?? { ai: { inputPerMillionUsd: 4, outputPerMillionUsd: 20 } };
  const inRate = settings.ai?.inputPerMillionUsd ?? 4;
  const outRate = settings.ai?.outputPerMillionUsd ?? 20;
  const personal = isPersonal(question);
  const norm = normalizeQuestion(question);

  // 1. Answer cache (not for personal questions: those depend on the asker's own data).
  if (!personal && norm) {
    const hit = await AiCache.findOneAndUpdate({ orgId: a.orgId, scope: cacheScope, question: norm }, { $inc: { hits: 1 } }, { returnDocument: 'after' }).lean();
    if (hit?.answer) {
      meter(a.orgId.toString(), { aiQuestions: 1, aiCacheHits: 1 });
      await AiLog.create({ orgId: a.orgId, userId: a.userId, question, mode: 'cache', inputTokens: 0, outputTokens: 0, costUsd: 0 });
      return { answer: hit.answer, sources: (hit.sources ?? []).map((s) => ({ title: s.title ?? '', heading: s.heading ?? '' })), mode: 'cache', costUsd: 0, estimatedClaudeCostUsd: 0 };
    }
  }

  // 2. Retrieval (free, local, permission-filtered).
  const chunks = await retrieve(a.orgId, scope, question);
  const facts = personal ? await personalFacts(a) : '';
  const context = [
    facts ? `PERSONAL FACTS (about the asker only):\n${facts}` : '',
    chunks.length ? chunks.map((c, i) => `[${i + 1}] ${c.title} - ${c.heading}\n${c.text}`).join('\n\n') : 'No matching policy extracts found.',
  ]
    .filter(Boolean)
    .join('\n\n');
  const sources = chunks.map((c) => ({ title: c.title, heading: c.heading }));

  // Rough token estimate (~4 characters per token) for the "what would this cost" figure.
  const estIn = Math.ceil((SYSTEM.length + context.length + question.length) / 4);
  const estOut = 350;
  const estimated = (estIn * inRate + estOut * outRate) / 1e6;

  let answer: string;
  let mode: 'demo' | 'claude' = 'demo';
  let cost = 0;
  let inTok = 0;
  let outTok = 0;

  if (config.anthropicKey) {
    const client = new Anthropic({ apiKey: config.anthropicKey });
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low' },
      cache_control: { type: 'ephemeral' },
      system: SYSTEM,
      messages: [{ role: 'user', content: `${context}\n\nQUESTION: ${question}` }],
    });
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
    answer = res.stop_reason === 'refusal' || !text ? "I can't answer that one. Please raise a ticket with HR." : text;
    const u = res.usage;
    inTok = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
    outTok = u.output_tokens ?? 0;
    cost = ((u.input_tokens ?? 0) * inRate + (u.cache_read_input_tokens ?? 0) * inRate * 0.1 + (u.cache_creation_input_tokens ?? 0) * inRate * 1.25 + outTok * outRate) / 1e6;
    mode = 'claude';
  } else {
    answer = demoAnswer(question, chunks, facts);
  }

  meter(a.orgId.toString(), {
    aiQuestions: 1,
    aiInputTokens: inTok,
    aiOutputTokens: outTok,
    aiCostUsd: cost,
    aiEstimatedCostUsd: mode === 'demo' ? estimated : cost,
  });
  await AiLog.create({ orgId: a.orgId, userId: a.userId, question, mode, inputTokens: inTok || estIn, outputTokens: outTok || estOut, costUsd: cost });
  if (!personal && norm && chunks.length) {
    await AiCache.updateOne({ orgId: a.orgId, scope: cacheScope, question: norm }, { $setOnInsert: { answer, sources } }, { upsert: true });
  }
  return { answer, sources, mode, costUsd: cost, estimatedClaudeCostUsd: estimated };
}

function demoAnswer(question: string, chunks: Chunk[], facts: string) {
  const parts: string[] = [];
  if (facts) parts.push(`Here is what I have on record for you:\n${facts}`);
  if (chunks.length) {
    parts.push(`From **${chunks[0].title} - ${chunks[0].heading}**:\n${chunks[0].text}`);
    if (chunks[1]) parts.push(`Also relevant, **${chunks[1].title} - ${chunks[1].heading}**:\n${chunks[1].text}`);
  }
  if (!parts.length) return `I couldn't find anything about "${question}" in your company's policies. Try different words, or raise a ticket with HR.`;
  return parts.join('\n\n');
}

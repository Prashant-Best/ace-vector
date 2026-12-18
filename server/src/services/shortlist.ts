/**
 * The shortlist model: predicts how likely HR is to shortlist an application, with no AI service.
 * Each company starts on the starter model (trained on sample data) and gets its own model once
 * HR has made enough real decisions. A person always decides; this only helps sort the list.
 */
import type { Types } from 'mongoose';
import { features } from '../ml/features.js';
import { bestThreshold, fit, metrics, predict, type LinearModel } from '../ml/model.js';
import { STARTER_MODEL } from '../ml/starterModel.js';
import { Application, Job, ShortlistModel } from '../models/hiring.js';
import { scoreApplication, type JobLike } from './scoring.js';

/** Decisions needed before a company gets its own model, and the point where accuracy usually levels off. */
export const MIN_DECISIONS = 100;
export const MIN_PER_SIDE = 30;
export const TARGET_DECISIONS = 300;

const POSITIVE = ['shortlisted', 'hr_interview', 'tech_interview', 'selected', 'offer_sent', 'offer_accepted'];

/** 1 = HR moved them forward, 0 = HR rejected them before that, null = no decision yet. */
export function labelOf(app: { stage?: string | null; history?: { stage?: string | null }[] | null }): 0 | 1 | null {
  const reached = new Set([app.stage, ...(app.history ?? []).map((h) => h.stage)]);
  if (POSITIVE.some((s) => reached.has(s))) return 1;
  if (app.stage === 'rejected') return 0;
  return null;
}

type Loaded = { model: LinearModel; source: 'starter' | 'company'; version: string };
const cache = new Map<string, { at: number; value: Loaded }>();

export async function loadModel(orgId: Types.ObjectId | string): Promise<Loaded> {
  const key = String(orgId);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const doc = await ShortlistModel.findOne({ orgId }).lean();
  const value: Loaded = doc?.weights?.length
    ? { model: { weights: doc.weights, bias: doc.bias ?? 0, mean: doc.mean, std: doc.std }, source: 'company', version: `company-${doc.version}` }
    : { model: { weights: [...STARTER_MODEL.weights], bias: STARTER_MODEL.bias, mean: [...STARTER_MODEL.mean], std: [...STARTER_MODEL.std] }, source: 'starter', version: STARTER_MODEL.version };
  cache.set(key, { at: Date.now(), value });
  return value;
}

export async function mlScore(orgId: Types.ObjectId | string, job: JobLike, resumeText: string) {
  const m = await loadModel(orgId);
  return { probability: Math.round(predict(m.model, features(job, resumeText)) * 100), source: m.source, version: m.version };
}

export async function decisionCounts(orgId: Types.ObjectId) {
  const apps = await Application.find({ orgId }, { stage: 1, 'history.stage': 1 }).lean();
  let shortlisted = 0;
  let rejected = 0;
  for (const a of apps) {
    const l = labelOf(a);
    if (l === 1) shortlisted++;
    else if (l === 0) rejected++;
  }
  return { shortlisted, rejected, total: shortlisted + rejected };
}

export async function modelStatus(orgId: Types.ObjectId) {
  const [doc, counts] = await Promise.all([ShortlistModel.findOne({ orgId }, { weights: 0, mean: 0, std: 0 }).lean(), decisionCounts(orgId)]);
  const canTrain = counts.total >= MIN_DECISIONS && counts.shortlisted >= MIN_PER_SIDE && counts.rejected >= MIN_PER_SIDE;
  return {
    source: doc ? 'company' : 'starter',
    current: doc
      ? { version: doc.version, trainedOn: doc.trainedOn, accuracy: doc.accuracy, rulesAccuracy: doc.rulesAccuracy, testedOn: doc.testedOn, trainedAt: doc.trainedAt, trainMs: doc.trainMs, trainedBy: doc.trainedBy }
      : { version: STARTER_MODEL.version, trainedOn: STARTER_MODEL.trainedOn, accuracy: STARTER_MODEL.accuracy, rulesAccuracy: STARTER_MODEL.rulesAccuracy },
    decisions: counts,
    newSinceTraining: doc ? Math.max(0, counts.total - (doc.trainedOn ?? 0)) : counts.total,
    canTrain,
    minDecisions: MIN_DECISIONS,
    minPerSide: MIN_PER_SIDE,
    targetDecisions: TARGET_DECISIONS,
  };
}

/**
 * Trains the company's own model from its HR decisions. Tests on a held-back 20% first, so the
 * accuracy shown is honest, then trains on everything. Re-scores applications still waiting.
 */
export async function trainCompanyModel(orgId: Types.ObjectId, byName: string) {
  const started = performance.now();
  const apps = await Application.find({ orgId }, { jobId: 1, resumeText: 1, stage: 1, 'history.stage': 1 }).lean();
  const jobs = new Map((await Job.find({ orgId }, { mustHave: 1, niceToHave: 1, minYears: 1 }).lean()).map((j) => [String(j._id), j]));
  const rows = apps
    .map((a) => ({ a, label: labelOf(a), job: jobs.get(String(a.jobId)) }))
    .filter((r): r is { a: typeof r.a; label: 0 | 1; job: NonNullable<typeof r.job> } => r.label !== null && !!r.job && !!r.a.resumeText);
  const pos = rows.filter((r) => r.label === 1);
  const neg = rows.filter((r) => r.label === 0);
  if (rows.length < MIN_DECISIONS || pos.length < MIN_PER_SIDE || neg.length < MIN_PER_SIDE) {
    return { trained: false as const, reason: `Needs at least ${MIN_DECISIONS} decisions with ${MIN_PER_SIDE} shortlisted and ${MIN_PER_SIDE} rejected (have ${pos.length} shortlisted, ${neg.length} rejected).` };
  }

  // Balance the two sides so the model does not just learn "most people get rejected".
  const n = Math.min(pos.length, neg.length);
  const pick = (a: typeof rows) => [...a].sort((x, y) => String(x.a._id).localeCompare(String(y.a._id))).slice(0, n);
  const balanced = [...pick(pos), ...pick(neg)];
  const X = balanced.map((r) => features(r.job, r.a.resumeText ?? ''));
  const y = balanced.map((r) => r.label);
  // Every 5th row of each side is held back for testing.
  const testIdx = new Set(balanced.map((_, i) => i).filter((i) => (i % n) % 5 === 0));
  const tr = (arr: unknown[]) => arr.filter((_, i) => !testIdx.has(i));
  const te = (arr: unknown[]) => arr.filter((_, i) => testIdx.has(i));
  const trial = fit(tr(X) as number[][], tr(y) as number[]);
  const testScores = (te(X) as number[][]).map((x) => predict(trial, x));
  const accuracy = metrics(testScores, te(y) as number[], 0.5).accuracy;
  const rulesTrain = (tr(balanced) as typeof balanced).map((r) => scoreApplication(r.job, r.a.resumeText ?? '').score.total);
  const cut = bestThreshold(rulesTrain, tr(y) as number[]);
  const rulesTest = (te(balanced) as typeof balanced).map((r) => scoreApplication(r.job, r.a.resumeText ?? '').score.total);
  const rulesAccuracy = metrics(rulesTest, te(y) as number[], cut).accuracy;

  const final = fit(X, y);
  const trainMs = Math.round(performance.now() - started);
  const prev = await ShortlistModel.findOne({ orgId }, { version: 1 }).lean();
  await ShortlistModel.updateOne(
    { orgId },
    {
      $set: {
        version: (prev?.version ?? 0) + 1,
        ...final,
        trainedOn: rows.length,
        shortlisted: pos.length,
        rejected: neg.length,
        accuracy: Math.round(accuracy * 1000) / 10,
        rulesAccuracy: Math.round(rulesAccuracy * 1000) / 10,
        testedOn: testIdx.size,
        trainMs,
        trainedAt: new Date(),
        trainedBy: byName,
      },
    },
    { upsert: true },
  );
  cache.delete(String(orgId));
  const rescored = await rescoreWaiting(orgId);
  return { trained: true as const, version: (prev?.version ?? 0) + 1, accuracy: Math.round(accuracy * 1000) / 10, rulesAccuracy: Math.round(rulesAccuracy * 1000) / 10, trainedOn: rows.length, trainMs, rescored };
}

/** Re-scores applications HR has not decided on yet, so the newest model is used for them. */
export async function rescoreWaiting(orgId: Types.ObjectId) {
  const waiting = await Application.find({ orgId, stage: { $in: ['applied', 'screening'] } }, { jobId: 1, resumeText: 1 }).lean();
  const jobs = new Map((await Job.find({ orgId }, { mustHave: 1, niceToHave: 1, minYears: 1 }).lean()).map((j) => [String(j._id), j]));
  const ops = [];
  for (const a of waiting) {
    const job = jobs.get(String(a.jobId));
    if (!job) continue;
    ops.push({ updateOne: { filter: { _id: a._id }, update: { $set: { 'score.ml': await mlScore(orgId, job, a.resumeText ?? '') } } } });
  }
  if (ops.length) await Application.bulkWrite(ops);
  return ops.length;
}

/**
 * Trains a small, explainable model (logistic regression) on past hiring decisions. No AI service, no GPU.
 * 1. Times a small trial run and prints how long the full training should take.
 * 2. Trains, then tests on 20% of rows it never saw, against the current rules scorer.
 * 3. Shows how accuracy grows with the number of decisions (how much data you need).
 *
 * Run: npx tsx src/ml/train.ts   (after src/ml/sample-data.ts)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scoreApplication } from '../services/scoring.js';
import { FEATURE_NAMES, features } from './features.js';
import { bestThreshold, fit, metrics, predict } from './model.js';
import { OUT_DIR, rng, type Row } from './sample-data.js';

const EPOCHS = 1500;

const fmt = (ms: number) => (ms < 1000 ? `${ms.toFixed(0)} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 60_000).toFixed(1)} min`);
const now = () => performance.now();

// ---------- Load data and split 80/20, keeping each split balanced ----------
const rows: Row[] = readFileSync(join(OUT_DIR, 'sample-applications.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const r = rng(7);
const shuffled = [...rows].sort(() => r() - 0.5);
const pos = shuffled.filter((x) => x.label === 1);
const neg = shuffled.filter((x) => x.label === 0);
const cut = (a: Row[]) => Math.round(a.length * 0.8);
const train = [...pos.slice(0, cut(pos)), ...neg.slice(0, cut(neg))].sort(() => r() - 0.5);
const test = [...pos.slice(cut(pos)), ...neg.slice(cut(neg))];
console.log(`Data: ${rows.length} decisions (${pos.length} shortlisted / ${neg.length} rejected) -> train ${train.length}, test ${test.length}\n`);

// ---------- 1. Estimate the time from a small trial ----------
const pilot = train.slice(0, 200);
let t0 = now();
const pilotX = pilot.map((x) => features(x.job, x.resumeText));
const featMsPerRow = (now() - t0) / pilot.length;
t0 = now();
fit(pilotX, pilot.map((x) => x.label), { epochs: 100 });
const trainMsPerRowEpoch = (now() - t0) / (pilot.length * 100);
const estimate = (n: number) => n * featMsPerRow + n * EPOCHS * trainMsPerRowEpoch;
console.log('TIME ESTIMATE (from a trial on 200 rows)');
console.log(`  Reading one resume into numbers: ${(featMsPerRow * 1000).toFixed(0)} microseconds`);
console.log(`  One training pass over one row:  ${(trainMsPerRowEpoch * 1e6).toFixed(0)} nanoseconds, ${EPOCHS} passes`);
for (const n of [300, 500, train.length, 10_000, 100_000]) console.log(`  ${String(n).padStart(7)} decisions -> about ${fmt(estimate(n))}`);
const predicted = estimate(train.length) + test.length * featMsPerRow;
console.log(`  This run (${train.length} train + ${test.length} test) -> about ${fmt(predicted)}\n`);

// ---------- 2. Train and test ----------
t0 = now();
const Xtr = train.map((x) => features(x.job, x.resumeText));
const ytr = train.map((x) => x.label);
const Xte = test.map((x) => features(x.job, x.resumeText));
const yte = test.map((x) => x.label);
const model = fit(Xtr, ytr);
const actual = now() - t0;
console.log(`TRAINING: took ${fmt(actual)} (estimate was ${fmt(predicted)})\n`);

const mTest = metrics(Xte.map((x) => predict(model, x)), yte, 0.5);
const rulesTrain = train.map((x) => scoreApplication(x.job, x.resumeText).score.total);
const rulesCut = bestThreshold(rulesTrain, ytr);
const rTest = metrics(test.map((x) => scoreApplication(x.job, x.resumeText).score.total), yte, rulesCut);
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
console.log(`RESULTS on ${test.length} decisions the model never saw`);
console.log(`                         Trained model   Current rules scorer (best cut-off ${rulesCut}/100)`);
console.log(`  Agrees with HR         ${pct(mTest.accuracy).padStart(13)}   ${pct(rTest.accuracy)}`);
console.log(`  Shortlists that HR kept ${pct(mTest.precision).padStart(12)}   ${pct(rTest.precision)}`);
console.log(`  HR picks it found      ${pct(mTest.recall).padStart(13)}   ${pct(rTest.recall)}`);
console.log(`  Ranking quality (AUC)  ${mTest.auc.toFixed(3).padStart(13)}   ${rTest.auc.toFixed(3)}\n`);

console.log('WHAT THE MODEL LEARNED (weight per feature; + pushes towards shortlist)');
FEATURE_NAMES.map((n, j) => ({ n, w: model.weights[j] }))
  .sort((a, b) => Math.abs(b.w) - Math.abs(a.w))
  .forEach(({ n, w }) => console.log(`  ${(w >= 0 ? '+' : '') + w.toFixed(2)}  ${n}`));

// ---------- 3. How many decisions are needed ----------
console.log('\nHOW MUCH DATA YOU NEED (same test set)');
const curve: { n: number; accuracy: number; ms: number }[] = [];
for (const n of [50, 100, 200, 300, 500, 1000, train.length]) {
  const half = Math.floor(n / 2);
  const sub = [...train.filter((x) => x.label).slice(0, half), ...train.filter((x) => !x.label).slice(0, half)];
  const s0 = now();
  const m = fit(sub.map((x) => features(x.job, x.resumeText)), sub.map((x) => x.label));
  const ms = now() - s0;
  const acc = metrics(Xte.map((x) => predict(m, x)), yte, 0.5).accuracy;
  curve.push({ n: sub.length, accuracy: acc, ms });
  console.log(`  ${String(sub.length).padStart(5)} decisions -> agrees with HR ${pct(acc)}  (trained in ${fmt(ms)})`);
}

// The starter model the app uses until a company has enough of its own decisions.
writeFileSync(
  join(import.meta.dirname, 'starterModel.ts'),
  `/** Made by src/ml/train.ts from the sample data. Used until a company has enough of its own hiring decisions. */\nexport const STARTER_MODEL = ${JSON.stringify({ version: 'starter-1', trainedOn: train.length, accuracy: Math.round(mTest.accuracy * 1000) / 10, rulesAccuracy: Math.round(rTest.accuracy * 1000) / 10, weights: model.weights.map((w) => +w.toFixed(5)), bias: +model.bias.toFixed(5), mean: model.mean.map((w) => +w.toFixed(5)), std: model.std.map((w) => +w.toFixed(5)) }, null, 2)} as const;\n`,
);
writeFileSync(
  join(OUT_DIR, 'model.json'),
  JSON.stringify({ kind: 'logistic-regression-v1', features: FEATURE_NAMES, ...model, trainedOn: train.length, test: { model: mTest, rules: { ...rTest, cutOff: rulesCut } }, timing: { estimatedMs: predicted, actualMs: actual }, curve, trainedAt: new Date().toISOString() }, null, 2),
);
console.log(`\nSaved the model to ${join(OUT_DIR, 'model.json')}`);

import { Schema, model } from 'mongoose';

const id = Schema.Types.ObjectId;

/** An automation a company can switch on or off. Steps are defined in code (services/automation.ts). */
const automationSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    key: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    settings: Schema.Types.Mixed,
  },
  { timestamps: true },
);
automationSchema.index({ orgId: 1, key: 1 }, { unique: true });
export const Automation = model('Automation', automationSchema);

const automationRunSchema = new Schema({
  orgId: { type: id, required: true, index: true },
  key: { type: String, required: true },
  eventId: { type: id },
  trigger: String,
  status: { type: String, enum: ['done', 'failed', 'skipped'], required: true },
  steps: [{ action: String, result: String, _id: false }],
  minutesSaved: { type: Number, default: 0 },
  error: String,
  at: { type: Date, default: Date.now, index: true },
});
export const AutomationRun = model('AutomationRun', automationRunSchema);

/** Metered usage per company per day, flushed from memory every few seconds. */
const usageSchema = new Schema({
  orgId: { type: id, index: true },
  day: { type: String, required: true },
  requests: { type: Number, default: 0 },
  serverMs: { type: Number, default: 0 },
  responseBytes: { type: Number, default: 0 },
  emails: { type: Number, default: 0 },
  aiQuestions: { type: Number, default: 0 },
  aiCacheHits: { type: Number, default: 0 },
  aiInputTokens: { type: Number, default: 0 },
  aiOutputTokens: { type: Number, default: 0 },
  aiCostUsd: { type: Number, default: 0 },
  aiEstimatedCostUsd: { type: Number, default: 0 },
  resumesScored: { type: Number, default: 0 },
});
usageSchema.index({ orgId: 1, day: 1 }, { unique: true });
export const UsageDaily = model('UsageDaily', usageSchema);

/** Platform-wide cost settings: fixed monthly bills and unit rates. One document. */
const costSettingsSchema = new Schema(
  {
    key: { type: String, default: 'main', unique: true },
    usdToInr: { type: Number, default: 94.5 },
    fixed: [{ name: String, kind: String, monthlyUsd: Number, _id: false }],
    storagePerGbUsd: { type: Number, default: 0.015 },
    transferPerGbUsd: { type: Number, default: 0.1 },
    emailPerThousandUsd: { type: Number, default: 1 },
    ai: {
      model: { type: String, default: 'claude-opus-5-5' },
      inputPerMillionUsd: { type: Number, default: 4 },
      outputPerMillionUsd: { type: Number, default: 20 },
    },
  },
  { timestamps: true },
);
export const CostSettings = model('CostSettings', costSettingsSchema);

/** Real invoice amounts entered (or later imported) per month, to compare with estimates. */
const billSchema = new Schema(
  {
    month: { type: String, required: true },
    provider: { type: String, required: true },
    amountUsd: { type: Number, required: true },
    source: { type: String, enum: ['manual', 'api'], default: 'manual' },
  },
  { timestamps: true },
);
billSchema.index({ month: 1, provider: 1 }, { unique: true });
export const Bill = model('Bill', billSchema);

/** HR policy documents the assistant answers from. */
const policySchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    title: { type: String, required: true },
    audience: { type: String, enum: ['everyone', 'managers', 'hr'], default: 'everyone' },
    sections: [{ heading: String, text: String, _id: false }],
  },
  { timestamps: true },
);
export const PolicyDoc = model('PolicyDoc', policySchema);

const aiCacheSchema = new Schema({
  orgId: { type: id, required: true },
  scope: { type: String, required: true },
  question: { type: String, required: true },
  answer: String,
  sources: [{ title: String, heading: String, _id: false }],
  hits: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});
aiCacheSchema.index({ orgId: 1, scope: 1, question: 1 }, { unique: true });
export const AiCache = model('AiCache', aiCacheSchema);

const aiLogSchema = new Schema({
  orgId: { type: id, required: true, index: true },
  userId: { type: id, required: true, index: true },
  question: String,
  mode: { type: String, enum: ['demo', 'claude', 'cache'] },
  inputTokens: Number,
  outputTokens: Number,
  costUsd: Number,
  at: { type: Date, default: Date.now },
});
export const AiLog = model('AiLog', aiLogSchema);

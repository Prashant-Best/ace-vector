import { Types } from 'mongoose';
import { AuditLog, Notification, Organization } from '../models/core.js';
import { Application, JoiningPlan } from '../models/hiring.js';
import { AiLog, Bill, CostSettings, PolicyDoc, UsageDaily } from '../models/ops.js';
import { Attendance, LeaveRequest, Person } from '../models/people.js';

/**
 * Real cost per company:
 *  - Fixed monthly bills (server, database, frontend, queue) are split between companies by their share of usage.
 *  - Variable costs (AI tokens, storage, data transfer, email) are charged to the company that caused them.
 *  - Entered invoices (Bill) are compared with the estimate, so the dashboard shows real vs expected.
 */

export const DEFAULT_FIXED = [
  { name: 'App server (Render Standard)', kind: 'server', monthlyUsd: 25 },
  { name: 'Database (MongoDB Atlas M10)', kind: 'database', monthlyUsd: 57 },
  { name: 'Frontend hosting (Vercel Pro)', kind: 'frontend', monthlyUsd: 20 },
  { name: 'Queue / cache (Redis)', kind: 'queue', monthlyUsd: 10 },
];

export interface CostSettingsShape {
  usdToInr: number;
  fixed: { name: string; kind: string; monthlyUsd: number }[];
  storagePerGbUsd: number;
  transferPerGbUsd: number;
  emailPerThousandUsd: number;
  ai: { model: string; inputPerMillionUsd: number; outputPerMillionUsd: number };
}

export async function getSettings(): Promise<CostSettingsShape> {
  if (!(await CostSettings.exists({ key: 'main' }))) await CostSettings.create({ key: 'main', fixed: DEFAULT_FIXED });
  return (await CostSettings.findOne({ key: 'main' }).lean()) as unknown as CostSettingsShape;
}

const STORAGE_MODELS = [Person, Attendance, LeaveRequest, Application, JoiningPlan, AuditLog, Notification, PolicyDoc, AiLog];
let storageCache: { at: number; map: Map<string, number> } | null = null;

/** Bytes stored per company, measured from the documents themselves. Cached for 10 minutes. */
async function storageByOrg() {
  if (storageCache && Date.now() - storageCache.at < 10 * 60_000) return storageCache.map;
  const map = new Map<string, number>();
  for (const M of STORAGE_MODELS) {
    const rows = await (M as any).aggregate([{ $group: { _id: '$orgId', bytes: { $sum: { $bsonSize: '$$ROOT' } } } }]);
    for (const r of rows) if (r._id) map.set(String(r._id), (map.get(String(r._id)) ?? 0) + r.bytes);
  }
  storageCache = { at: Date.now(), map };
  return map;
}

const GB = 1024 ** 3;

export async function costReport(month: string, onlyOrgId?: Types.ObjectId) {
  const s = await getSettings();
  const fx = s.usdToInr ?? 94.5;
  const fixedUsd = (s.fixed ?? []).reduce((a, f) => a + (f.monthlyUsd ?? 0), 0);

  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const now = new Date();
  const isCurrent = now.getUTCFullYear() === y && now.getUTCMonth() + 1 === m;
  const elapsed = isCurrent ? Math.max(now.getUTCDate(), 1) : daysInMonth;
  const projection = daysInMonth / elapsed;

  const usage = await UsageDaily.aggregate([
    { $match: { day: { $regex: `^${month}` } } },
    {
      $group: {
        _id: '$orgId',
        requests: { $sum: '$requests' },
        serverMs: { $sum: '$serverMs' },
        responseBytes: { $sum: '$responseBytes' },
        emails: { $sum: '$emails' },
        aiQuestions: { $sum: '$aiQuestions' },
        aiCacheHits: { $sum: '$aiCacheHits' },
        aiCostUsd: { $sum: '$aiCostUsd' },
        aiEstimatedCostUsd: { $sum: '$aiEstimatedCostUsd' },
        resumesScored: { $sum: '$resumesScored' },
      },
    },
  ]);
  const daily = await UsageDaily.aggregate([
    { $match: { day: { $regex: `^${month}` }, ...(onlyOrgId ? { orgId: onlyOrgId } : {}) } },
    { $group: { _id: '$day', requests: { $sum: '$requests' }, aiQuestions: { $sum: '$aiQuestions' }, aiCostUsd: { $sum: '$aiCostUsd' }, aiEstimatedCostUsd: { $sum: '$aiEstimatedCostUsd' } } },
    { $sort: { _id: 1 } },
  ]);

  const storage = await storageByOrg();
  const orgs = await Organization.find({}).lean();
  const heads = await Person.aggregate([{ $match: { status: { $in: ['employee', 'joiner'] } } }, { $group: { _id: '$orgId', n: { $sum: 1 } } }]);

  const totalMs = usage.reduce((a, u) => a + (u.serverMs ?? 0), 0) || 1;
  const totalBytes = [...storage.values()].reduce((a, b) => a + b, 0) || 1;

  const rows = orgs.map((o) => {
    const u = usage.find((x) => x._id && String(x._id) === String(o._id)) ?? {};
    const bytes = storage.get(String(o._id)) ?? 0;
    const employees = heads.find((h) => String(h._id) === String(o._id))?.n ?? 0;
    // Usage share: 70% server time, 30% data stored.
    const share = 0.7 * ((u.serverMs ?? 0) / totalMs) + 0.3 * (bytes / totalBytes);
    const fixedShareUsd = fixedUsd * share;
    const storageUsd = (bytes / GB) * (s.storagePerGbUsd ?? 0.015);
    const transferUsd = ((u.responseBytes ?? 0) / GB) * (s.transferPerGbUsd ?? 0.1) * projection;
    const emailUsd = ((u.emails ?? 0) / 1000) * (s.emailPerThousandUsd ?? 1) * projection;
    const aiUsd = (u.aiCostUsd ?? 0) * projection;
    const aiIfClaudeUsd = (u.aiEstimatedCostUsd ?? 0) * projection;
    const totalUsd = fixedShareUsd + storageUsd + transferUsd + emailUsd + aiUsd;
    const revenueInr = o.plan === 'internal' ? 0 : employees * (o.pricePerEmployeeInr ?? 0);
    return {
      orgId: String(o._id),
      name: o.name,
      plan: o.plan,
      employees,
      sharePct: Math.round(share * 1000) / 10,
      requests: u.requests ?? 0,
      storageMb: Math.round((bytes / 1024 / 1024) * 100) / 100,
      aiQuestions: u.aiQuestions ?? 0,
      aiCacheHits: u.aiCacheHits ?? 0,
      resumesScored: u.resumesScored ?? 0,
      usd: { fixedShare: fixedShareUsd, storage: storageUsd, transfer: transferUsd, email: emailUsd, ai: aiUsd, aiIfClaude: aiIfClaudeUsd, total: totalUsd },
      inr: { total: totalUsd * fx, perEmployee: employees ? (totalUsd * fx) / employees : 0, revenue: revenueInr, margin: revenueInr - totalUsd * fx },
    };
  });

  const bills = await Bill.find({ month }).lean();
  const billedUsd = bills.reduce((a, b) => a + b.amountUsd, 0);
  const visible = onlyOrgId ? rows.filter((r) => r.orgId === String(onlyOrgId)) : rows;
  const totals = rows.reduce(
    (a, r) => ({ usd: a.usd + r.usd.total, revenueInr: a.revenueInr + r.inr.revenue, employees: a.employees + r.employees, aiUsd: a.aiUsd + r.usd.ai, aiIfClaudeUsd: a.aiIfClaudeUsd + r.usd.aiIfClaude }),
    { usd: 0, revenueInr: 0, employees: 0, aiUsd: 0, aiIfClaudeUsd: 0 },
  );
  // Fixed costs are paid even when no company uses them; show anything unallocated on the platform line.
  const allocatedFixed = rows.reduce((a, r) => a + r.usd.fixedShare, 0);

  return {
    month,
    fx,
    projectedFromDays: isCurrent ? elapsed : null,
    settings: { fixed: s.fixed, storagePerGbUsd: s.storagePerGbUsd, transferPerGbUsd: s.transferPerGbUsd, emailPerThousandUsd: s.emailPerThousandUsd, ai: s.ai },
    fixedUsd,
    unallocatedFixedUsd: Math.max(fixedUsd - allocatedFixed, 0),
    bills: bills.map((b) => ({ provider: b.provider, amountUsd: b.amountUsd, source: b.source })),
    billedUsd,
    totals: onlyOrgId ? undefined : { ...totals, inr: totals.usd * fx, marginInr: totals.revenueInr - (totals.usd + Math.max(fixedUsd - allocatedFixed, 0)) * fx },
    orgs: visible,
    daily,
  };
}

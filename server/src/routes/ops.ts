import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { requireOrg, requirePerm, requirePlatformAdmin } from '../auth/session.js';
import { config } from '../config.js';
import { dayKey, notFound, parse } from '../lib/http.js';
import { Membership, Organization } from '../models/core.js';
import { Application, Job, JoiningPlan } from '../models/hiring.js';
import { AiLog, Automation, AutomationRun, Bill, CostSettings, PolicyDoc } from '../models/ops.js';
import { Attendance, LeaveRequest, Person } from '../models/people.js';
import { ask } from '../services/assistant.js';
import { audit } from '../services/audit.js';
import { TEMPLATES, templateByKey } from '../services/automation.js';
import { costReport, getSettings } from '../services/costs.js';
import { reportIds } from '../services/people.js';

export const opsRouter = Router();

// ---------------- Dashboards ----------------

opsRouter.get('/home', async (req, res) => {
  const a = requireOrg(req);
  const today = dayKey();
  const orgId = a.orgId;
  const out: Record<string, unknown> = { role: a.role, orgName: a.orgName };
  if (['company_admin', 'hr', 'it'].includes(a.role)) {
    const [employees, joiners, openJobs, candidates, pendingLeave, presentToday, onLeaveToday, activePlans, runs] = await Promise.all([
      Person.countDocuments({ orgId, status: 'employee' }),
      Person.countDocuments({ orgId, status: 'joiner' }),
      Job.countDocuments({ orgId, status: 'open' }),
      Application.countDocuments({ orgId, stage: { $nin: ['rejected', 'offer_accepted'] } }),
      LeaveRequest.countDocuments({ orgId, status: 'pending' }),
      Attendance.countDocuments({ orgId, date: today, status: { $in: ['present', 'late', 'half_day'] } }),
      Attendance.countDocuments({ orgId, date: today, status: 'on_leave' }),
      JoiningPlan.countDocuments({ orgId, status: 'active' }),
      AutomationRun.aggregate([{ $match: { orgId, at: { $gte: new Date(Date.now() - 30 * 86400_000) }, status: 'done' } }, { $group: { _id: null, n: { $sum: 1 }, minutes: { $sum: '$minutesSaved' } } }]),
    ]);
    out.stats = { employees, joiners, openJobs, candidates, pendingLeave, presentToday, onLeaveToday, activePlans, automationRuns30d: runs[0]?.n ?? 0, hoursSaved30d: Math.round((runs[0]?.minutes ?? 0) / 6) / 10 };
  }
  if (a.role === 'manager') {
    const ids = await reportIds(orgId, a.personId);
    const [team, pending, present, onLeave] = await Promise.all([
      ids.length,
      LeaveRequest.countDocuments({ orgId, status: 'pending', personId: { $in: ids } }),
      Attendance.countDocuments({ orgId, date: today, personId: { $in: ids }, status: { $in: ['present', 'late', 'half_day'] } }),
      Attendance.countDocuments({ orgId, date: today, personId: { $in: ids }, status: 'on_leave' }),
    ]);
    out.team = { size: team, pendingLeave: pending, presentToday: present, onLeaveToday: onLeave };
  }
  res.json(out);
});

// ---------------- Automations ----------------

opsRouter.get('/automations', async (req, res) => {
  const a = requirePerm(req, 'automation.read');
  const [states, stats, recent] = await Promise.all([
    Automation.find({ orgId: a.orgId }).lean(),
    AutomationRun.aggregate([
      { $match: { orgId: a.orgId, at: { $gte: new Date(Date.now() - 30 * 86400_000) } } },
      { $group: { _id: { key: '$key', status: '$status' }, n: { $sum: 1 }, minutes: { $sum: '$minutesSaved' } } },
    ]),
    AutomationRun.find({ orgId: a.orgId }).sort({ at: -1 }).limit(40).lean(),
  ]);
  const totalMinutes = stats.reduce((s, x) => s + x.minutes, 0);
  res.json({
    hoursSaved30d: Math.round(totalMinutes / 6) / 10,
    automations: TEMPLATES.map((t) => {
      const s = states.find((x) => x.key === t.key);
      const st = stats.filter((x) => x._id.key === t.key);
      return {
        key: t.key,
        name: t.name,
        description: t.description,
        module: t.module,
        trigger: t.trigger,
        minutesSaved: t.minutesSaved,
        enabled: s ? s.enabled : true,
        settings: { ...(t.defaults ?? {}), ...((s?.settings as object) ?? {}) },
        runs30d: st.filter((x) => x._id.status === 'done').reduce((n, x) => n + x.n, 0),
        failed30d: st.filter((x) => x._id.status === 'failed').reduce((n, x) => n + x.n, 0),
      };
    }),
    recent: recent.map((r) => ({ ...r, name: templateByKey(r.key)?.name ?? r.key })),
  });
});

opsRouter.patch('/automations/:key', async (req, res) => {
  const a = requirePerm(req, 'automation.manage');
  const t = templateByKey(String(req.params.key));
  if (!t) throw notFound('Automation not found');
  const body = parse(z.object({ enabled: z.boolean().optional(), settings: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])).optional() }), req.body);
  const doc = await Automation.findOneAndUpdate({ orgId: a.orgId, key: t.key }, { $set: body }, { upsert: true, returnDocument: 'after' });
  await audit(a, 'automation.update', t.name, body);
  res.json({ automation: doc });
});

// ---------------- Assistant ----------------

opsRouter.post('/assistant/ask', async (req, res) => {
  const a = requirePerm(req, 'assistant.use');
  const { question } = parse(z.object({ question: z.string().min(3).max(500) }), req.body);
  const org = await Organization.findById(a.orgId).lean();
  const limit = org?.settings?.aiMonthlyQuestionsPerPerson ?? 40;
  const monthStart = new Date(dayKey().slice(0, 7) + '-01T00:00:00Z');
  const used = await AiLog.countDocuments({ orgId: a.orgId, userId: a.userId, at: { $gte: monthStart }, mode: { $ne: 'cache' } });
  if (used >= limit) return res.status(429).json({ error: 'AI_LIMIT', message: `You have used your ${limit} assistant questions for this month.` });
  const out = await ask(a, question);
  res.json({ ...out, usedThisMonth: used + (out.mode === 'cache' ? 0 : 1), limit, live: !!config.anthropicKey });
});

opsRouter.get('/assistant/status', async (req, res) => {
  const a = requirePerm(req, 'assistant.use');
  const docs = await PolicyDoc.find({ orgId: a.orgId }, { title: 1, audience: 1 }).lean();
  res.json({ live: !!config.anthropicKey, model: 'claude-opus-5-5', policies: docs });
});

// ---------------- Costs ----------------

const monthQ = (q: unknown) => (typeof q === 'string' && /^\d{4}-\d{2}$/.test(q) ? q : dayKey().slice(0, 7));

/** Company view: its own cost, per employee, and AI usage. */
opsRouter.get('/costs/company', async (req, res) => {
  const a = requirePerm(req, 'cost.read');
  // A company sees its own share only, never the platform's bills or other companies.
  const { bills: _b, billedUsd: _bu, unallocatedFixedUsd: _u, fixedUsd: _f, settings, ...rest } = await costReport(monthQ(req.query.month), a.orgId);
  res.json({ ...rest, settings: { ai: settings.ai } });
});

// ---------------- Platform (SaaS owner) ----------------

opsRouter.get('/platform/costs', async (req, res) => {
  requirePlatformAdmin(req);
  res.json(await costReport(monthQ(req.query.month)));
});

opsRouter.put('/platform/costs/settings', async (req, res) => {
  const a = requirePlatformAdmin(req);
  const body = parse(
    z.object({
      usdToInr: z.number().min(1).max(500),
      fixed: z.array(z.object({ name: z.string().min(1).max(80), kind: z.string().max(30), monthlyUsd: z.number().min(0).max(100000) })).max(30),
      storagePerGbUsd: z.number().min(0),
      transferPerGbUsd: z.number().min(0),
      emailPerThousandUsd: z.number().min(0),
      ai: z.object({ model: z.string(), inputPerMillionUsd: z.number().min(0), outputPerMillionUsd: z.number().min(0) }),
    }),
    req.body,
  );
  await getSettings();
  await CostSettings.updateOne({ key: 'main' }, body);
  await audit({ ...a, orgId: null }, 'platform.costs.settings');
  res.json({ ok: true });
});

opsRouter.put('/platform/bills', async (req, res) => {
  const a = requirePlatformAdmin(req);
  const body = parse(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/), provider: z.string().min(1).max(80), amountUsd: z.number().min(0) }), req.body);
  await Bill.updateOne({ month: body.month, provider: body.provider }, { amountUsd: body.amountUsd, source: 'manual' }, { upsert: true });
  await audit({ ...a, orgId: null }, 'platform.bill', `${body.month} ${body.provider}`);
  res.json({ ok: true });
});

opsRouter.get('/platform/orgs', async (req, res) => {
  requirePlatformAdmin(req);
  const orgs = await Organization.find({}).sort({ createdAt: 1 }).lean();
  const [heads, members] = await Promise.all([
    Person.aggregate([{ $match: { status: 'employee' } }, { $group: { _id: '$orgId', n: { $sum: 1 } } }]),
    Membership.aggregate([{ $group: { _id: '$orgId', n: { $sum: 1 } } }]),
  ]);
  res.json({
    orgs: orgs.map((o) => ({
      ...o,
      employees: heads.find((h) => (h._id as Types.ObjectId).equals(o._id))?.n ?? 0,
      accounts: members.find((h) => (h._id as Types.ObjectId).equals(o._id))?.n ?? 0,
    })),
  });
});

opsRouter.patch('/platform/orgs/:id', async (req, res) => {
  const a = requirePlatformAdmin(req);
  const body = parse(z.object({ status: z.enum(['active', 'suspended']).optional(), plan: z.enum(['trial', 'starter', 'growth', 'enterprise', 'internal']).optional(), pricePerEmployeeInr: z.number().min(0).optional() }), req.body);
  const org = await Organization.findByIdAndUpdate(req.params.id, body, { returnDocument: 'after' });
  if (!org) throw notFound('Company not found');
  await audit({ ...a, orgId: org._id }, 'platform.org.update', org.name, body);
  res.json({ org });
});

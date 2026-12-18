import { Router } from 'express';
import { z } from 'zod';
import { requirePerm } from '../auth/session.js';
import { badRequest, notFound, parse } from '../lib/http.js';
import { User } from '../models/core.js';
import { EmailLog } from '../models/email.js';
import { audit } from '../services/audit.js';
import { appLink, emailConfigured, emailStatus, esc, layout, orgName, queueEmail } from '../services/email.js';

export const emailRouter = Router();

// The email log shows who was emailed about what, so it uses the same permission as the audit log (admin and HR).

emailRouter.get('/email/status', async (req, res) => {
  const a = requirePerm(req, 'audit.read');
  const since = new Date(Date.now() - 30 * 86400_000);
  const counts = await EmailLog.aggregate([{ $match: { orgId: a.orgId, createdAt: { $gte: since } } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
  res.json({
    ...emailStatus(),
    last30Days: Object.fromEntries(counts.map((c) => [c._id, c.n])),
  });
});

emailRouter.get('/email/log', async (req, res) => {
  const a = requirePerm(req, 'audit.read');
  const q = parse(
    z.object({
      status: z.enum(['queued', 'sending', 'sent', 'failed', 'skipped']).optional(),
      find: z.string().max(100).optional(),
    }),
    req.query,
  );
  const filter: Record<string, unknown> = { orgId: a.orgId };
  if (q.status) filter.status = q.status;
  if (q.find) {
    const re = new RegExp(q.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ to: re }, { toName: re }, { subject: re }];
  }
  const emails = await EmailLog.find(filter, {
    html: 0,
    text: 0,
    attachments: 0,
  })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  res.json({ emails });
});

emailRouter.get('/email/log/:id', async (req, res) => {
  const a = requirePerm(req, 'audit.read');
  const e = await EmailLog.findOne({ _id: req.params.id, orgId: a.orgId }, { attachments: 0 }).lean();
  if (!e) throw notFound('Email not found');
  res.json({ email: e });
});

emailRouter.post('/email/log/:id/retry', async (req, res) => {
  const a = requirePerm(req, 'audit.read');
  if (!emailConfigured()) throw badRequest('Email is not set up yet');
  const e = await EmailLog.findOne({ _id: req.params.id, orgId: a.orgId });
  if (!e) throw notFound('Email not found');
  if (e.status !== 'failed') throw badRequest('Only failed emails can be sent again');
  if (e.kind === 'offer_letter') throw badRequest('Resend offer letters from the candidate in Hiring, so the latest offer is attached');
  e.set({ status: 'queued', attempts: 0, nextAttemptAt: new Date() });
  await e.save();
  await audit(a, 'email.retry', e.to);
  res.json({ ok: true });
});

/** Sends a test email to the signed-in person, to check the Brevo setup end to end. */
emailRouter.post('/email/test', async (req, res) => {
  const a = requirePerm(req, 'audit.read');
  const u = await User.findById(a.userId, { email: 1, name: 1 }).lean();
  if (!u) throw notFound('User not found');
  const name = await orgName(a.orgId);
  const e = await queueEmail({
    orgId: a.orgId,
    to: u.email,
    toName: u.name,
    subject: `Test email from ${name}`,
    kind: 'test',
    html: layout({
      orgName: name,
      heading: 'Email is working',
      paragraphs: [`Hi ${esc(u.name.split(' ')[0])},`, 'This is a test from Ace Vector. If you can read this, offer letters, payslip alerts, leave and helpdesk emails will reach your team.'],
      button: { label: 'Open Ace Vector', href: appLink('/company/email') },
    }),
  });
  await audit(a, 'email.test', u.email);
  res.json({ email: { status: e.status, reason: e.reason, to: e.to } });
});

import express, { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { can, requirePerm, setSession } from '../auth/session.js';
import { badRequest, forbidden, HttpError, notFound, parse } from '../lib/http.js';
import { Department, Membership, Organization, User } from '../models/core.js';
import { Application, DEFAULT_STAGES, Job, JoiningPlan, ResumeFile } from '../models/hiring.js';
import { Person } from '../models/people.js';
import { audit } from '../services/audit.js';
import { emit } from '../services/events.js';
import { detectType, extractResumeText, RESUME_MAX_BYTES } from '../services/resumeFile.js';
import { scoreApplication } from '../services/scoring.js';
import { mlScore, modelStatus, trainCompanyModel } from '../services/shortlist.js';
import { offerLetterFor, sendOfferEmail } from '../services/offerLetter.js';
import { appLink, esc, layout, queueEmail } from '../services/email.js';
import { hashPassword } from './auth.js';

export const hiringRouter = Router();

// ---------------- Public careers page ----------------

async function orgBySlug(slug: string) {
  const org = await Organization.findOne({ slug, status: 'active' }).lean();
  if (!org) throw notFound('Company not found');
  return org;
}

hiringRouter.get('/public/orgs/:slug/jobs', async (req, res) => {
  const org = await orgBySlug(String(req.params.slug));
  const jobs = await Job.find({ orgId: org._id, status: 'open' }, { title: 1, location: 1, employmentType: 1, departmentId: 1, minYears: 1, createdAt: 1 }).sort({ createdAt: -1 }).lean();
  const depts = await Department.find({ orgId: org._id }).lean();
  res.json({ org: { name: org.name, slug: org.slug }, jobs: jobs.map((j) => ({ ...j, department: depts.find((d) => d._id.equals(j.departmentId ?? undefined))?.name })) });
});

hiringRouter.get('/public/orgs/:slug/jobs/:jobId', async (req, res) => {
  const org = await orgBySlug(String(req.params.slug));
  const job = await Job.findOne({ _id: req.params.jobId, orgId: org._id, status: 'open' }, { stages: 0, hiringManagerPersonId: 0 }).lean();
  if (!job) throw notFound('Job not found');
  res.json({ org: { name: org.name, slug: org.slug }, job });
});

// Upload a CV (PDF or Word). Returns the text so the candidate can check it before applying.
const uploadsByIp = new Map<string, { n: number; since: number }>();
hiringRouter.post(
  '/public/orgs/:slug/resume',
  express.raw({ type: () => true, limit: RESUME_MAX_BYTES }),
  async (req, res) => {
    const org = await orgBySlug(String(req.params.slug));
    const now = Date.now();
    const seen = uploadsByIp.get(req.ip ?? '');
    const count = seen && now - seen.since < 3600_000 ? seen : { n: 0, since: now };
    if (count.n >= 20) throw new HttpError(429, 'TOO_MANY', 'Too many uploads. Please try again in an hour.');
    uploadsByIp.set(req.ip ?? '', { ...count, n: count.n + 1 });

    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) throw badRequest('The file was empty');
    const type = detectType(buf);
    if (!type) throw badRequest('Please upload a PDF or Word (.docx) file');
    let text = '';
    try {
      text = await extractResumeText(buf, type);
    } catch {
      throw badRequest('We could not read this file. Try saving it again as PDF, or paste the text instead.');
    }
    const rawName = String(req.headers['x-file-name'] ?? 'resume');
    let fileName = rawName;
    try { fileName = decodeURIComponent(rawName); } catch { /* keep raw */ }
    fileName = fileName.replace(/[^\w .()-]/g, '_').slice(0, 120) || 'resume';
    const file = await ResumeFile.create({ orgId: org._id, fileName, mimeType: type, size: buf.length, data: buf, expiresAt: new Date(now + 24 * 3600_000) });
    res.status(201).json({
      fileId: String(file._id),
      fileName,
      text,
      warning: text.length < 80 ? 'Very little text was found. If this is a scanned CV, please paste the text below.' : undefined,
    });
  },
);

hiringRouter.post('/public/orgs/:slug/jobs/:jobId/apply', async (req, res) => {
  const org = await orgBySlug(String(req.params.slug));
  const body = parse(
    z.object({
      name: z.string().min(2).max(100),
      email: z.email(),
      phone: z.string().max(20).optional(),
      password: z.string().min(8).max(100),
      resumeText: z.string().min(80, 'Please paste your full resume').max(20000),
      resumeFileId: z.string().regex(/^[a-f0-9]{24}$/).optional(),
    }),
    req.body,
  );
  const job = await Job.findOne({ _id: req.params.jobId, orgId: org._id, status: 'open' }).lean();
  if (!job) throw notFound('Job not found');
  const email = body.email.toLowerCase();
  if (await User.exists({ email })) throw new HttpError(409, 'EXISTS', 'An account with this email already exists. Sign in to apply.');
  const user = await User.create({ email, name: body.name, passwordHash: await hashPassword(body.password) });
  const person = await Person.findOneAndUpdate(
    { orgId: org._id, email },
    { $setOnInsert: { orgId: org._id, email, name: body.name, phone: body.phone, status: 'candidate' }, $set: { userId: user._id } },
    { upsert: true, returnDocument: 'after' },
  );
  await Membership.create({ orgId: org._id, userId: user._id, role: 'candidate', personId: person._id });
  const app = await Application.create({ orgId: org._id, jobId: job._id, personId: person._id, resumeText: body.resumeText, history: [{ stage: 'applied', at: new Date(), byName: body.name }] });
  if (body.resumeFileId) {
    await ResumeFile.updateOne({ _id: body.resumeFileId, orgId: org._id, applicationId: null }, { $set: { applicationId: app._id }, $unset: { expiresAt: 1 } });
  }
  await emit(org._id, 'application.created', { applicationId: String(app._id) });
  await queueEmail({
    orgId: org._id,
    to: email,
    toName: body.name,
    subject: `We received your application for ${job.title}`,
    kind: 'application_received',
    html: layout({
      orgName: org.name,
      heading: 'Thanks for applying',
      paragraphs: [
        `Hi ${esc(body.name.split(' ')[0])},`,
        `We have received your application for <b>${esc(job.title)}</b>. Our team reviews every application, and you will get an email when anything changes.`,
        'You can follow your application any time by signing in with this email address.',
      ],
      button: { label: 'Track your application', href: appLink('/candidate') },
    }),
  });
  setSession(res, String(user._id), String(org._id));
  res.status(201).json({ ok: true, portal: '/candidate' });
});

// ---------------- Candidate portal ----------------

hiringRouter.get('/candidate/applications', async (req, res) => {
  const a = requirePerm(req, 'candidate.self', 'joining.self');
  const apps = await Application.find({ orgId: a.orgId, personId: a.personId }, { resumeText: 0, score: 0 }).populate('jobId', 'title location employmentType').sort({ createdAt: -1 }).lean();
  res.json({ applications: apps });
});

hiringRouter.post('/candidate/applications/:id/offer', async (req, res) => {
  const a = requirePerm(req, 'candidate.self');
  const { accept } = parse(z.object({ accept: z.boolean() }), req.body);
  const app = await Application.findOne({ _id: req.params.id, orgId: a.orgId, personId: a.personId });
  if (!app || app.offer?.status !== 'sent') throw notFound('No open offer');
  app.offer.status = accept ? 'accepted' : 'declined';
  app.offer.respondedAt = new Date();
  app.stage = accept ? 'offer_accepted' : 'rejected';
  app.history.push({ stage: app.stage, at: new Date(), byName: a.name, note: accept ? 'Offer accepted' : 'Offer declined' });
  await app.save();
  if (accept) await emit(a.orgId, 'offer.accepted', { applicationId: String(app._id) });
  await audit(a, accept ? 'offer.accept' : 'offer.decline', String(app._id));
  res.json({ ok: true });
});

// ---------------- Recruiter side ----------------

async function jobScope(a: Awaited<ReturnType<typeof requirePerm>>) {
  // Managers (read-only hiring) see only jobs they are hiring for.
  return can(a, 'hiring.write') ? { orgId: a.orgId } : { orgId: a.orgId, hiringManagerPersonId: a.personId };
}

// ---------------- Shortlist model ----------------

hiringRouter.get('/hiring/model', async (req, res) => {
  const a = requirePerm(req, 'hiring.read');
  res.json(await modelStatus(a.orgId));
});

hiringRouter.post('/hiring/model/train', async (req, res) => {
  const a = requirePerm(req, 'hiring.write');
  const result = await trainCompanyModel(a.orgId, a.name);
  if (!result.trained) throw badRequest(result.reason);
  await audit(a, 'hiring.model_trained', `v${result.version}`, { trainedOn: result.trainedOn, accuracy: result.accuracy });
  res.json({ result, status: await modelStatus(a.orgId) });
});

hiringRouter.get('/jobs', async (req, res) => {
  const a = requirePerm(req, 'hiring.read');
  const jobs = await Job.find(await jobScope(a)).sort({ status: -1, createdAt: -1 }).lean();
  const counts = await Application.aggregate([{ $match: { orgId: a.orgId, jobId: { $in: jobs.map((j) => j._id) } } }, { $group: { _id: { job: '$jobId', stage: '$stage' }, n: { $sum: 1 } } }]);
  const depts = await Department.find({ orgId: a.orgId }).lean();
  res.json({
    jobs: jobs.map((j) => {
      const c = counts.filter((x) => x._id.job.equals(j._id));
      return { ...j, department: depts.find((d) => j.departmentId && d._id.equals(j.departmentId))?.name, total: c.reduce((s, x) => s + x.n, 0), byStage: Object.fromEntries(c.map((x) => [x._id.stage, x.n])) };
    }),
  });
});

const jobInput = z.object({
  title: z.string().min(2).max(120),
  departmentId: z.string().optional(),
  location: z.string().max(80).optional(),
  employmentType: z.string().max(40).optional(),
  description: z.string().max(5000).optional(),
  mustHave: z.array(z.string().max(40)).max(10).default([]),
  niceToHave: z.array(z.string().max(40)).max(10).default([]),
  minYears: z.number().min(0).max(40).default(0),
  hiringManagerPersonId: z.string().optional(),
  status: z.enum(['open', 'closed']).optional(),
});

hiringRouter.post('/jobs', async (req, res) => {
  const a = requirePerm(req, 'hiring.write');
  const job = await Job.create({ ...parse(jobInput, req.body), orgId: a.orgId, stages: DEFAULT_STAGES });
  await audit(a, 'job.create', job.title);
  res.status(201).json({ job });
});

hiringRouter.patch('/jobs/:id', async (req, res) => {
  const a = requirePerm(req, 'hiring.write');
  const job = await Job.findOneAndUpdate({ _id: req.params.id, orgId: a.orgId }, parse(jobInput.partial(), req.body), { returnDocument: 'after' });
  if (!job) throw notFound('Job not found');
  await audit(a, 'job.update', job.title);
  res.json({ job });
});

hiringRouter.get('/jobs/:id', async (req, res) => {
  const a = requirePerm(req, 'hiring.read');
  const job = await Job.findOne({ _id: req.params.id, ...(await jobScope(a)) }).lean();
  if (!job) throw notFound('Job not found');
  const apps = await Application.find({ orgId: a.orgId, jobId: job._id }, { resumeText: 0 }).populate('personId', 'name email phone').sort({ 'score.total': -1 }).lean();
  res.json({ job, applications: apps, canEdit: can(a, 'hiring.write') });
});

hiringRouter.get('/applications/:id', async (req, res) => {
  const a = requirePerm(req, 'hiring.read');
  const app = await Application.findOne({ _id: req.params.id, orgId: a.orgId }).populate('personId', 'name email phone').populate('jobId', 'title mustHave niceToHave minYears hiringManagerPersonId').lean();
  if (!app) throw notFound('Application not found');
  const job = app.jobId as unknown as { hiringManagerPersonId?: Types.ObjectId };
  if (!can(a, 'hiring.write') && !a.personId?.equals(job?.hiringManagerPersonId)) throw forbidden();
  const file = await ResumeFile.findOne({ orgId: a.orgId, applicationId: app._id }, { fileName: 1, size: 1 }).lean();
  res.json({ application: app, canEdit: can(a, 'hiring.write'), resumeFile: file ? { fileName: file.fileName, size: file.size } : null });
});

hiringRouter.get('/applications/:id/resume-file', async (req, res) => {
  const a = requirePerm(req, 'hiring.read');
  const app = await Application.findOne({ _id: req.params.id, orgId: a.orgId }).populate('jobId', 'hiringManagerPersonId').lean();
  if (!app) throw notFound('Application not found');
  const job = app.jobId as unknown as { hiringManagerPersonId?: Types.ObjectId };
  if (!can(a, 'hiring.write') && !a.personId?.equals(job?.hiringManagerPersonId)) throw forbidden();
  const file = await ResumeFile.findOne({ orgId: a.orgId, applicationId: app._id }).lean();
  if (!file) throw notFound('No file was uploaded for this application');
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${file.fileName.replace(/"/g, '')}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(Buffer.from(file.data.buffer ?? file.data));
});

hiringRouter.post('/applications/:id/move', async (req, res) => {
  const a = requirePerm(req, 'hiring.write');
  const { stage, note } = parse(z.object({ stage: z.enum(DEFAULT_STAGES as [string, ...string[]]), note: z.string().max(500).optional() }), req.body);
  if (['offer_sent', 'offer_accepted'].includes(stage)) throw badRequest('Use "Send offer" for offers');
  const app = await Application.findOne({ _id: req.params.id, orgId: a.orgId });
  if (!app) throw notFound('Application not found');
  if (app.stage === 'offer_accepted') throw new HttpError(409, 'LOCKED', 'This candidate already accepted an offer');
  app.stage = stage;
  app.history.push({ stage, at: new Date(), byName: a.name, note });
  await app.save();
  await emit(a.orgId, 'application.stage_changed', { applicationId: String(app._id), stage });
  await audit(a, 'application.move', String(app._id), { stage });
  res.json({ application: app });
});

hiringRouter.post('/applications/:id/offer', async (req, res) => {
  const a = requirePerm(req, 'hiring.write');
  const body = parse(z.object({ ctcInr: z.number().min(1), joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), designation: z.string().max(100) }), req.body);
  const app = await Application.findOne({ _id: req.params.id, orgId: a.orgId });
  if (!app) throw notFound('Application not found');
  if (!['selected', 'tech_interview', 'hr_interview', 'shortlisted'].includes(app.stage ?? '')) throw badRequest('Move the candidate forward before sending an offer');
  app.offer = { ...body, status: 'sent', sentAt: new Date(), sentByName: a.name };
  app.stage = 'offer_sent';
  app.history.push({ stage: 'offer_sent', at: new Date(), byName: a.name, note: `Offer: ₹${body.ctcInr.toLocaleString('en-IN')} per year, joining ${body.joiningDate}` });
  await app.save();
  await emit(a.orgId, 'application.stage_changed', { applicationId: String(app._id), stage: 'offer_sent' });
  await audit(a, 'offer.send', String(app._id));
  const mail = await sendOfferEmail(a.orgId, app._id);
  res.json({ application: app, email: mail ? { status: mail.status, reason: mail.reason, to: mail.to } : null });
});

/** Sends the offer letter email again, for example after the candidate fixed a typo in their address. */
hiringRouter.post('/applications/:id/offer/resend', async (req, res) => {
  const a = requirePerm(req, 'hiring.write');
  const app = await Application.findOne({ _id: req.params.id, orgId: a.orgId }, { offer: 1 }).lean();
  if (app?.offer?.status !== 'sent') throw badRequest('There is no open offer to resend');
  const mail = await sendOfferEmail(a.orgId, app._id);
  await audit(a, 'offer.resend', String(app._id));
  res.json({ email: mail ? { status: mail.status, reason: mail.reason, to: mail.to } : null });
});

function sendPdf(res: express.Response, pdf: Buffer, filename: string) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename.replace(/[^\w .-]/g, '')}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}

hiringRouter.get('/applications/:id/offer-letter.pdf', async (req, res) => {
  const a = requirePerm(req, 'hiring.write');
  const o = await offerLetterFor(a.orgId, String(req.params.id));
  if (!o) throw notFound('No offer for this application');
  sendPdf(res, o.pdf, o.filename);
});

hiringRouter.get('/candidate/applications/:id/offer-letter.pdf', async (req, res) => {
  const a = requirePerm(req, 'candidate.self', 'joining.self');
  const o = await offerLetterFor(a.orgId, String(req.params.id), a.personId ?? new Types.ObjectId());
  if (!o) throw notFound('No offer found');
  sendPdf(res, o.pdf, o.filename);
});

hiringRouter.post('/applications/:id/rescore', async (req, res) => {
  const a = requirePerm(req, 'hiring.write');
  const app = await Application.findOne({ _id: req.params.id, orgId: a.orgId });
  if (!app) throw notFound('Application not found');
  const job = await Job.findById(app.jobId).lean();
  const { parsed, score } = scoreApplication(job ?? {}, app.resumeText ?? '');
  app.parsed = { skills: parsed.skills, years: parsed.years, noticeDays: parsed.noticeDays ?? undefined, education: parsed.education ?? undefined };
  app.set('score', { ...score, ml: await mlScore(a.orgId, job ?? {}, app.resumeText ?? '') });
  await app.save();
  res.json({ application: app });
});

// ---------------- Onboarding ----------------

hiringRouter.get('/joining/me', async (req, res) => {
  const a = requirePerm(req, 'joining.self');
  const [plan, person] = await Promise.all([JoiningPlan.findOne({ orgId: a.orgId, personId: a.personId }).lean(), Person.findById(a.personId).lean()]);
  const manager = person?.managerId ? await Person.findById(person.managerId, { name: 1, designation: 1, email: 1 }).lean() : null;
  const dept = person?.departmentId ? await Department.findById(person.departmentId).lean() : null;
  res.json({ plan, person, manager, department: dept });
});

hiringRouter.post('/joining/tasks/:key', async (req, res) => {
  const a = requirePerm(req, 'joining.self');
  const { fileName } = parse(z.object({ fileName: z.string().max(200).optional() }), req.body ?? {});
  const plan = await JoiningPlan.findOne({ orgId: a.orgId, personId: a.personId });
  const task = plan?.tasks.find((t) => t.key === req.params.key);
  if (!plan || !task) throw notFound('Task not found');
  if (task.owner !== 'joiner') throw forbidden('This task is done by the company');
  task.status = 'done';
  task.doneAt = new Date();
  task.doneByName = a.name;
  if (fileName) task.fileName = fileName;
  await plan.save();
  res.json({ plan });
});

hiringRouter.get('/onboarding', async (req, res) => {
  const a = requirePerm(req, 'onboarding.read');
  const plans = await JoiningPlan.find({ orgId: a.orgId, status: req.query.status === 'completed' ? 'completed' : 'active' }).sort({ joiningDate: 1 }).populate('personId', 'name email designation managerId').lean();
  res.json({ plans });
});

/** Incoming joiners for a manager. */
hiringRouter.get('/onboarding/my-joiners', async (req, res) => {
  const a = requirePerm(req, 'people.read.team');
  const joiners = await Person.find({ orgId: a.orgId, managerId: a.personId, status: 'joiner' }, { _id: 1 }).lean();
  const plans = await JoiningPlan.find({ orgId: a.orgId, personId: { $in: joiners.map((j) => j._id) }, status: 'active' }).populate('personId', 'name designation').lean();
  res.json({ plans });
});

hiringRouter.post('/onboarding/:planId/tasks/:key', async (req, res) => {
  const a = requirePerm(req, 'onboarding.hr', 'onboarding.it', 'people.read.team');
  const plan = await JoiningPlan.findOne({ _id: req.params.planId, orgId: a.orgId });
  const task = plan?.tasks.find((t) => t.key === req.params.key);
  if (!plan || !task) throw notFound('Task not found');
  const person = await Person.findById(plan.personId).lean();
  const ok =
    (task.owner === 'hr' && can(a, 'onboarding.hr')) ||
    (task.owner === 'it' && can(a, 'onboarding.it')) ||
    (task.owner === 'manager' && (can(a, 'onboarding.hr') || a.personId?.equals(person?.managerId ?? undefined)));
  if (!ok) throw forbidden('This task belongs to someone else');
  task.status = task.status === 'done' ? 'todo' : 'done';
  task.doneAt = task.status === 'done' ? new Date() : undefined;
  task.doneByName = task.status === 'done' ? a.name : undefined;
  await plan.save();
  await audit(a, 'onboarding.task', `${person?.name}: ${task.title}`, { status: task.status });
  res.json({ plan });
});

hiringRouter.post('/onboarding/:planId/activate', async (req, res) => {
  const a = requirePerm(req, 'onboarding.hr');
  const { force } = parse(z.object({ force: z.boolean().optional() }), req.body ?? {});
  const plan = await JoiningPlan.findOne({ _id: req.params.planId, orgId: a.orgId });
  if (!plan) throw notFound('Plan not found');
  const open = plan.tasks.filter((t) => t.status !== 'done');
  if (open.length && !force) throw new HttpError(409, 'OPEN_TASKS', `${open.length} task(s) still open: ${open.map((t) => t.title).join(', ')}`);
  plan.status = 'completed';
  await plan.save();
  await emit(a.orgId, 'joining.completed', { personId: String(plan.personId) });
  await audit(a, 'onboarding.activate', String(plan.personId), { forced: !!force && open.length > 0 });
  res.json({ plan });
});

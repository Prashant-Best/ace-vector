import type { Types } from 'mongoose';
import { addDays, dayKey, workingDaysBetween } from '../lib/http.js';
import { DomainEvent, Membership, Organization } from '../models/core.js';
import { Application, Job, JoiningPlan, ShortlistModel } from '../models/hiring.js';
import { Automation, AutomationRun } from '../models/ops.js';
import { Attendance, LeaveBalance, LeaveRequest, LeaveType, Person } from '../models/people.js';
import { notifyRoles, notifyUser, systemAudit } from './audit.js';
import { emit } from './events.js';
import { meter } from './metering.js';
import { scoreApplication } from './scoring.js';
import { Asset, Ticket } from '../models/service.js';
import { retrieve } from './assistant.js';
import { modelStatus, mlScore, trainCompanyModel } from './shortlist.js';
import { Salary, PayrollRun } from '../models/payroll.js';
import { buildRun, currentMonth, ptStateFor } from './payroll.js';

/**
 * Automation templates. Each company switches them on or off and can change their settings.
 * Every run is recorded with its steps and the minutes of manual work it saved.
 */

interface RunCtx {
  orgId: Types.ObjectId;
  payload: Record<string, any>;
  settings: Record<string, any>;
  step: (action: string, result: string) => void;
}

interface Template {
  key: string;
  name: string;
  description: string;
  trigger: string;
  module: 'hiring' | 'onboarding' | 'leave' | 'assets' | 'helpdesk' | 'payroll';
  minutesSaved: number;
  defaults?: Record<string, any>;
  run: (ctx: RunCtx) => Promise<void | 'skipped'>;
}

/** The standard joining checklist, with due dates counted back from the joining date. */
export function joiningTasks(joiningDate: string) {
  const d = (n: number) => addDays(joiningDate, n);
  return [
    { key: 'id_proof', title: 'Upload ID proof (PAN, masked Aadhaar)', owner: 'joiner', dueDate: d(-7) },
    { key: 'education', title: 'Upload education certificates', owner: 'joiner', dueDate: d(-7) },
    { key: 'bank', title: 'Add bank details for salary', owner: 'joiner', dueDate: d(-5) },
    { key: 'handbook', title: 'Read and accept the employee handbook', owner: 'joiner', dueDate: d(-3) },
    { key: 'verify_docs', title: 'Verify joiner documents', owner: 'hr', dueDate: d(-3) },
    { key: 'laptop', title: 'Prepare laptop and accessories', owner: 'it', dueDate: d(-2) },
    { key: 'accounts', title: 'Create email and app accounts', owner: 'it', dueDate: d(-1) },
    { key: 'buddy', title: 'Assign an onboarding buddy', owner: 'manager', dueDate: d(-2) },
    { key: 'first_week', title: 'Share first-week plan', owner: 'manager', dueDate: d(-1) },
  ].map((t) => ({ ...t, status: 'todo' as const }));
}

async function userOf(orgId: Types.ObjectId, personId: unknown) {
  if (!personId) return null;
  const m = await Membership.findOne({ orgId, personId }).lean();
  return m?.userId ?? null;
}

const lastRetrainCheck = new Map<string, number>();

export const TEMPLATES: Template[] = [
  {
    key: 'auto_screen',
    name: 'Screen new applications',
    description: 'Reads each new resume, scores it against the job, moves it to Screening and tells the recruiter about strong matches. Never rejects anyone.',
    trigger: 'application.created',
    module: 'hiring',
    minutesSaved: 10,
    defaults: { notifyAbove: 70 },
    async run({ orgId, payload, settings, step }) {
      const app = await Application.findOne({ _id: payload.applicationId, orgId });
      if (!app) return 'skipped';
      const job = await Job.findById(app.jobId).lean();
      const { parsed, score } = scoreApplication(job ?? {}, app.resumeText ?? '');
      app.parsed = { skills: parsed.skills, years: parsed.years, noticeDays: parsed.noticeDays ?? undefined, education: parsed.education ?? undefined };
      const ml = await mlScore(orgId, job ?? {}, app.resumeText ?? '');
      app.set('score', { ...score, ml });
      if (app.stage === 'applied') {
        app.stage = 'screening';
        app.history.push({ stage: 'screening', at: new Date(), byName: 'Automation', note: `Scored ${score.total}/100` });
      }
      await app.save();
      meter(orgId.toString(), { resumesScored: 1 });
      step('Read resume', `${parsed.skills.length} skills, ${parsed.years} years found`);
      step('Scored against job', `${score.total}/100${score.passedFilters ? ', meets every requirement' : ', misses a requirement'}`);
      step('Shortlist model', `${ml.probability}% likely to be shortlisted (${ml.source === 'company' ? 'your model' : 'starter model'})`);
      if (score.total >= (settings.notifyAbove ?? 70)) {
        const p = await Person.findById(app.personId).lean();
        await notifyRoles(orgId, ['hr', 'company_admin'], `Strong match: ${p?.name}`, `${score.total}/100 for ${job?.title}`, `/company/hiring/${app.jobId}`);
        step('Told recruiters', 'Strong match notification sent');
      }
    },
  },
  {
    key: 'shortlist_retrain',
    name: 'Learn from hiring decisions',
    description: 'Retrains the shortlist model from your HR decisions once enough new ones come in, and re-scores applications still waiting. Runs on our server, no AI service.',
    trigger: 'schedule',
    module: 'hiring',
    minutesSaved: 2,
    defaults: { afterNewDecisions: 20 },
    async run({ orgId, settings, step }) {
      const key = String(orgId);
      if (Date.now() - (lastRetrainCheck.get(key) ?? 0) < 30 * 60_000) return 'skipped';
      lastRetrainCheck.set(key, Date.now());
      const doc = await ShortlistModel.findOne({ orgId }, { trainedAt: 1 }).lean();
      if (doc?.trainedAt && Date.now() - doc.trainedAt.getTime() < 6 * 3600_000) return 'skipped';
      const st = await modelStatus(orgId);
      if (!st.canTrain || (st.source === 'company' && st.newSinceTraining < Number(settings.afterNewDecisions ?? 20))) return 'skipped';
      const r = await trainCompanyModel(orgId, 'Automation');
      if (!r.trained) return 'skipped';
      step('Trained', `Version ${r.version} on ${r.trainedOn} decisions in ${r.trainMs} ms`);
      step('Tested', `Agrees with HR ${r.accuracy}% (rules scorer ${r.rulesAccuracy}%)`);
      step('Re-scored', `${r.rescored} waiting application(s)`);
      await notifyRoles(orgId, ['hr', 'company_admin'], 'Shortlist model updated', `Learned from ${r.trainedOn} decisions; agrees with HR ${r.accuracy}% of the time`, '/company/hiring');
    },
  },
  {
    key: 'candidate_updates',
    name: 'Keep candidates informed',
    description: 'Tells the candidate whenever their application moves to a new stage.',
    trigger: 'application.stage_changed',
    module: 'hiring',
    minutesSaved: 5,
    async run({ orgId, payload, step }) {
      const app = await Application.findOne({ _id: payload.applicationId, orgId }).lean();
      if (!app) return 'skipped';
      const job = await Job.findById(app.jobId).lean();
      const messages: Record<string, string> = {
        shortlisted: 'Good news: you have been shortlisted. We will contact you to schedule an interview.',
        hr_interview: 'Your HR interview is being scheduled.',
        tech_interview: 'You have moved to the technical interview.',
        selected: 'Congratulations, you have been selected. An offer is on its way.',
        rejected: 'Thank you for your time. We will not be moving forward this time.',
      };
      const msg = messages[app.stage ?? ''];
      if (!msg) return 'skipped';
      await notifyUser(orgId, await userOf(orgId, app.personId), `${job?.title}: update`, msg, '/candidate', { email: true, kind: 'candidate_update' });
      step('Notified candidate', app.stage ?? '');
    },
  },
  {
    key: 'onboarding_plan',
    name: 'Start onboarding when an offer is accepted',
    description: 'Turns the candidate into a new joiner, creates their joining plan with tasks for them, HR, IT and the manager, and tells everyone involved.',
    trigger: 'offer.accepted',
    module: 'onboarding',
    minutesSaved: 90,
    async run({ orgId, payload, step }) {
      const app = await Application.findOne({ _id: payload.applicationId, orgId }).lean();
      if (!app) return 'skipped';
      const job = await Job.findById(app.jobId).lean();
      const joiningDate = app.offer?.joiningDate ?? addDays(dayKey(), 14);
      await Person.updateOne(
        { _id: app.personId, orgId },
        { status: 'joiner', joiningDate, designation: app.offer?.designation ?? job?.title, departmentId: job?.departmentId, managerId: job?.hiringManagerPersonId },
      );
      await Membership.updateOne({ orgId, personId: app.personId }, { role: 'new_joiner' });
      step('Candidate became new joiner', `Joining ${joiningDate}`);
      const tasks = joiningTasks(joiningDate);
      await JoiningPlan.updateOne(
        { personId: app.personId },
        { $setOnInsert: { orgId, personId: app.personId, joiningDate, status: 'active', tasks } },
        { upsert: true },
      );
      step('Joining plan created', `${tasks.length} tasks for joiner, HR, IT and manager`);
      const p = await Person.findById(app.personId).lean();
      await notifyUser(orgId, await userOf(orgId, app.personId), 'Welcome aboard!', 'Your joining plan is ready. Start with your documents.', '/joining', { email: true, kind: 'welcome' });
      await notifyRoles(orgId, ['hr', 'it', 'company_admin'], `New joiner: ${p?.name}`, `Joining on ${joiningDate}. Tasks assigned.`, '/company/onboarding');
      if (job?.hiringManagerPersonId) await notifyUser(orgId, await userOf(orgId, job.hiringManagerPersonId), `${p?.name} joins your team on ${joiningDate}`, 'Assign a buddy and share a first-week plan.', '/employee');
      step('Notified', 'Joiner, HR, IT and hiring manager');
    },
  },
  {
    key: 'joining_activation',
    name: 'Activate employee on joining',
    description: 'When onboarding is complete, gives the person an employee code, employee access and their leave balances.',
    trigger: 'joining.completed',
    module: 'onboarding',
    minutesSaved: 30,
    async run({ orgId, payload, step }) {
      const person = await Person.findOne({ _id: payload.personId, orgId });
      if (!person) return 'skipped';
      const count = await Person.countDocuments({ orgId, employeeCode: { $exists: true } });
      person.status = 'employee';
      person.employeeCode = person.employeeCode ?? `AV${String(count + 1001).padStart(5, '0')}`;
      await person.save();
      await Membership.updateOne({ orgId, personId: person._id }, { role: 'employee' });
      step('Employee activated', person.employeeCode ?? '');
      const year = new Date().getFullYear();
      const types = await LeaveType.find({ orgId }).lean();
      for (const t of types) {
        await LeaveBalance.updateOne({ orgId, personId: person._id, typeId: t._id, year }, { $setOnInsert: { allowed: t.daysPerYear, used: 0 } }, { upsert: true });
      }
      step('Leave balances created', types.map((t) => t.code).join(', '));
      const offer = await Application.findOne({ orgId, personId: person._id, stage: 'offer_accepted' }, { offer: 1 }).lean();
      if (offer?.offer?.ctcInr && !(await Salary.exists({ orgId, personId: person._id }))) {
        await Salary.create({ orgId, personId: person._id, ctcAnnual: offer.offer.ctcInr, ptState: ptStateFor(person.location), pf: true, effectiveFrom: currentMonth(), updatedByName: 'Automation' });
        step('Salary set from offer', `₹${offer.offer.ctcInr.toLocaleString('en-IN')} a year`);
      }
      await notifyUser(orgId, await userOf(orgId, person._id), 'You are now an employee', 'Your employee portal, attendance and leave are ready.', '/employee', { email: true, kind: 'welcome' });
      step('Notified', person.name);
    },
  },
  {
    key: 'leave_notify',
    name: 'Send leave requests to the manager',
    description: 'Routes each leave request to the right approver and tells them right away.',
    trigger: 'leave.requested',
    module: 'leave',
    minutesSaved: 2,
    async run({ orgId, payload, step }) {
      const lr = await LeaveRequest.findOne({ _id: payload.leaveId, orgId }).lean();
      if (!lr) return 'skipped';
      const p = await Person.findById(lr.personId).lean();
      if (lr.approverPersonId) {
        await notifyUser(orgId, await userOf(orgId, lr.approverPersonId), `Leave request from ${p?.name}`, `${lr.days} day(s), ${lr.from} to ${lr.to}`, '/employee/approvals', { email: true, kind: 'leave' });
        step('Sent to manager', 'Approval request delivered');
      } else {
        await notifyRoles(orgId, ['hr'], `Leave request from ${p?.name}`, `${lr.days} day(s). No manager on record.`, '/company/leave', { email: true, kind: 'leave' });
        step('Sent to HR', 'No manager on record');
      }
    },
  },
  {
    key: 'leave_attendance',
    name: 'Update attendance when leave is approved',
    description: 'Marks the approved days as "On leave" in attendance and tells the employee.',
    trigger: 'leave.approved',
    module: 'leave',
    minutesSaved: 5,
    async run({ orgId, payload, step }) {
      const lr = await LeaveRequest.findOne({ _id: payload.leaveId, orgId }).lean();
      if (!lr) return 'skipped';
      const days = workingDaysBetween(lr.from, lr.to);
      for (const date of days) {
        await Attendance.updateOne({ orgId, personId: lr.personId, date }, { $set: { status: 'on_leave', source: 'leave' } }, { upsert: true });
      }
      step('Attendance updated', `${days.length} day(s) marked On leave`);
      await notifyUser(orgId, await userOf(orgId, lr.personId), 'Leave approved', `${lr.from} to ${lr.to}`, '/employee/leave', { email: true, kind: 'leave' });
      step('Notified employee', 'Approval message sent');
    },
  },
  {
    key: 'leave_escalation',
    name: 'Escalate stuck leave approvals',
    description: 'If a manager has not answered a leave request in time, HR is asked to decide.',
    trigger: 'schedule',
    module: 'leave',
    minutesSaved: 3,
    defaults: { afterHours: 48 },
    async run({ orgId, settings, step }) {
      const cutoff = new Date(Date.now() - (settings.afterHours ?? 48) * 3600 * 1000);
      const stuck = await LeaveRequest.find({ orgId, status: 'pending', escalatedToHr: false, createdAt: { $lt: cutoff } }).lean();
      if (!stuck.length) return 'skipped';
      await LeaveRequest.updateMany({ _id: { $in: stuck.map((s) => s._id) } }, { escalatedToHr: true });
      await notifyRoles(orgId, ['hr'], `${stuck.length} leave request(s) waiting too long`, 'Managers have not answered. Please decide.', '/company/leave', { email: true, kind: 'leave' });
      step('Escalated to HR', `${stuck.length} request(s)`);
    },
  },
  {
    key: 'laptop_reserve',
    name: 'Keep a laptop ready for each new joiner',
    description: 'When an offer is accepted, keeps a laptop from stock aside for the joiner and tells IT. If none is in stock, IT is told to buy one.',
    trigger: 'offer.accepted',
    module: 'assets',
    minutesSaved: 15,
    async run({ orgId, payload, step }) {
      const app = await Application.findOne({ _id: payload.applicationId, orgId }).lean();
      if (!app) return 'skipped';
      const p = await Person.findById(app.personId).lean();
      if (await Asset.exists({ orgId, type: 'laptop', $or: [{ reservedFor: app.personId }, { assignedTo: app.personId }] })) return 'skipped';
      const laptop = await Asset.findOneAndUpdate(
        { orgId, type: 'laptop', status: 'in_stock' },
        { status: 'reserved', reservedFor: app.personId, $push: { history: { action: `Kept for ${p?.name} (joining)`, byName: 'Automation', at: new Date() } } },
        { sort: { purchaseDate: -1 }, returnDocument: 'after' },
      );
      if (laptop) {
        step('Laptop kept aside', `${laptop.tag} ${laptop.name}`);
        await notifyRoles(orgId, ['it'], `Laptop ${laptop.tag} kept for ${p?.name}`, 'Set it up before their joining date.', '/company/assets');
      } else {
        step('No laptop in stock', 'IT asked to buy one');
        await notifyRoles(orgId, ['it', 'company_admin'], `No laptop in stock for ${p?.name}`, 'Buy or free up a laptop before their joining date.', '/company/assets');
      }
    },
  },
  {
    key: 'asset_handover',
    name: 'Hand over kept items on joining',
    description: 'When a joiner becomes an employee, everything kept for them is recorded as handed over to them.',
    trigger: 'joining.completed',
    module: 'assets',
    minutesSaved: 5,
    async run({ orgId, payload, step }) {
      const items = await Asset.find({ orgId, reservedFor: payload.personId, status: 'reserved' });
      if (!items.length) return 'skipped';
      for (const it of items) {
        it.status = 'assigned';
        it.assignedTo = it.reservedFor;
        it.reservedFor = undefined;
        it.history.push({ action: 'Handed over on joining', byName: 'Automation' });
        await it.save();
      }
      step('Handed over', items.map((i) => i.tag).join(', '));
    },
  },
  {
    key: 'ticket_route',
    name: 'Route helpdesk tickets',
    description: 'Sends each new ticket to IT or HR, sets its reply deadline by priority, and for HR and payroll questions suggests the matching policy so many people get an answer at once.',
    trigger: 'ticket.created',
    module: 'helpdesk',
    minutesSaved: 4,
    defaults: { urgentHours: 4, highHours: 8, normalHours: 24, lowHours: 72 },
    async run({ orgId, payload, settings, step }) {
      const t = await Ticket.findOne({ _id: payload.ticketId, orgId });
      if (!t) return 'skipped';
      const hours = Number(settings[`${t.priority}Hours`] ?? 24);
      t.dueAt = new Date(t.createdAt!.getTime() + hours * 3600_000);
      step('Deadline set', `${hours} h for ${t.priority} priority`);
      if (!t.assetId && t.category === 'it' && /laptop|computer|charger|keyboard|screen|battery/i.test(`${t.subject} ${t.description ?? ''}`)) {
        const asset = await Asset.findOne({ orgId, assignedTo: t.requesterPersonId, type: 'laptop' }).lean();
        if (asset) {
          t.assetId = asset._id;
          step('Linked device', asset.tag);
        }
      }
      if (t.team === 'hr') {
        const hits = await retrieve(orgId, 'everyone', `${t.subject} ${t.description ?? ''}`, 1);
        if (hits.length) {
          const h = hits[0];
          t.comments.push({ byName: 'Ace Vector', kind: 'suggestion', text: `This may answer your question (${h.title}, ${h.heading}): ${h.text}` });
          step('Suggested a policy', `${h.title}: ${h.heading}`);
        }
      }
      await t.save();
      const p = await Person.findById(t.requesterPersonId).lean();
      await notifyRoles(orgId, [t.team as 'it' | 'hr'], `New ${t.category} ticket TKT-${t.number}`, `${p?.name}: ${t.subject}`, '/company/helpdesk', { email: true, kind: 'ticket' });
      step('Sent to team', t.team === 'it' ? 'IT' : 'HR');
    },
  },
  {
    key: 'payroll_draft',
    name: 'Prepare the monthly payroll',
    description: 'On the chosen day each month, works out everyone’s pay from salaries and attendance, and tells HR the draft is ready to check and finalise.',
    trigger: 'schedule',
    module: 'payroll',
    minutesSaved: 240,
    defaults: { onDay: 25 },
    async run({ orgId, settings, step }) {
      const day = Number(new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric' }).format(new Date()));
      if (day < Number(settings.onDay ?? 25)) return 'skipped';
      const month = currentMonth();
      if (await PayrollRun.exists({ orgId, month })) return 'skipped';
      if (!(await Salary.exists({ orgId }))) return 'skipped';
      const run = await buildRun(orgId, month, 'Automation');
      const t = run?.totals;
      step('Worked out pay', `${t?.people ?? 0} people, net ₹${(t?.net ?? 0).toLocaleString('en-IN')}`);
      step('Unpaid days from attendance', `${t?.lopDays ?? 0} day(s)`);
      if (run?.missingSalary?.length) step('Missing salary', run.missingSalary.map((m) => m.name).join(', '));
      await notifyRoles(orgId, ['hr', 'company_admin'], `Payroll for ${month} is ready to check`, `${t?.people ?? 0} payslips drafted${run?.missingSalary?.length ? `, ${run.missingSalary.length} without a salary` : ''}`, '/company/payroll', { email: true, kind: 'payroll' });
    },
  },
  {
    key: 'ticket_sla',
    name: 'Flag tickets past their deadline',
    description: 'Marks open tickets that missed their reply deadline and tells the team and the company admin.',
    trigger: 'schedule',
    module: 'helpdesk',
    minutesSaved: 3,
    async run({ orgId, step }) {
      const late = await Ticket.find({ orgId, status: { $in: ['open', 'in_progress'] }, breached: false, dueAt: { $lt: new Date() } }, { number: 1, team: 1 }).lean();
      if (!late.length) return 'skipped';
      await Ticket.updateMany({ _id: { $in: late.map((t) => t._id) } }, { breached: true });
      for (const team of ['it', 'hr'] as const) {
        const n = late.filter((t) => t.team === team).length;
        if (n) await notifyRoles(orgId, [team, 'company_admin'], `${n} ${team === 'it' ? 'IT' : 'HR'} ticket(s) past deadline`, late.filter((t) => t.team === team).map((t) => `TKT-${t.number}`).join(', '), '/company/helpdesk', { email: true, kind: 'ticket' });
      }
      step('Flagged late tickets', late.map((t) => `TKT-${t.number}`).join(', '));
    },
  },
  {
    key: 'ticket_autoclose',
    name: 'Close resolved tickets',
    description: 'Closes resolved tickets when the person has not replied for a few days.',
    trigger: 'schedule',
    module: 'helpdesk',
    minutesSaved: 1,
    defaults: { afterDays: 3 },
    async run({ orgId, settings, step }) {
      const cutoff = new Date(Date.now() - Number(settings.afterDays ?? 3) * 86400_000);
      const old = await Ticket.find({ orgId, status: 'resolved', resolvedAt: { $lt: cutoff } }, { _id: 1 }).lean();
      if (!old.length) return 'skipped';
      await Ticket.updateMany(
        { _id: { $in: old.map((t) => t._id) } },
        { status: 'closed', $push: { comments: { byName: 'System', kind: 'system', text: 'Closed automatically: no reply after it was resolved', at: new Date() } } },
      );
      step('Closed', `${old.length} ticket(s)`);
    },
  },
];

export const templateByKey = (k: string) => TEMPLATES.find((t) => t.key === k);

async function automationState(orgId: Types.ObjectId, key: string) {
  const a = await Automation.findOne({ orgId, key }).lean();
  const t = templateByKey(key)!;
  return { enabled: a ? a.enabled : true, settings: { ...(t.defaults ?? {}), ...((a?.settings as object) ?? {}) } };
}

async function runTemplate(t: Template, orgId: Types.ObjectId, payload: Record<string, any>, eventId?: Types.ObjectId) {
  const state = await automationState(orgId, t.key);
  if (!state.enabled) return;
  const steps: { action: string; result: string }[] = [];
  try {
    const r = await t.run({ orgId, payload, settings: state.settings, step: (action, result) => steps.push({ action, result }) });
    if (r === 'skipped' && t.trigger === 'schedule') return; // nothing to do: don't clutter the history
    await AutomationRun.create({ orgId, key: t.key, eventId, trigger: t.trigger, status: r === 'skipped' ? 'skipped' : 'done', steps, minutesSaved: r === 'skipped' ? 0 : t.minutesSaved });
  } catch (e) {
    await AutomationRun.create({ orgId, key: t.key, eventId, trigger: t.trigger, status: 'failed', steps, error: (e as Error).message });
    throw e;
  }
}

async function processEvents() {
  for (let i = 0; i < 25; i++) {
    const ev = await DomainEvent.findOneAndUpdate({ status: 'pending' }, { status: 'processing', $inc: { attempts: 1 } }, { sort: { createdAt: 1 }, returnDocument: 'after' });
    if (!ev) return;
    try {
      for (const t of TEMPLATES.filter((x) => x.trigger === ev.type)) await runTemplate(t, ev.orgId as Types.ObjectId, (ev.payload as Record<string, any>) ?? {}, ev._id);
      ev.status = 'done';
      ev.processedAt = new Date();
    } catch (e) {
      ev.status = ev.attempts >= 3 ? 'failed' : 'pending';
      ev.error = (e as Error).message;
      console.error('automation failed', ev.type, e);
    }
    await ev.save();
  }
}

async function runSchedules() {
  const orgs = await Organization.find({ status: 'active' }, { _id: 1 }).lean();
  for (const o of orgs) for (const t of TEMPLATES.filter((x) => x.trigger === 'schedule')) await runTemplate(t, o._id, {}).catch((e) => console.error(e));
}

export function startAutomationWorker() {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await processEvents();
    } finally {
      busy = false;
    }
  };
  const a = setInterval(() => tick().catch((e) => console.error(e)), 1500);
  const b = setInterval(() => runSchedules().catch((e) => console.error(e)), 60_000);
  return () => {
    clearInterval(a);
    clearInterval(b);
  };
}

export { emit };

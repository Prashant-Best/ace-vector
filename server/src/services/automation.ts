import type { Types } from 'mongoose';
import { addDays, dayKey, workingDaysBetween } from '../lib/http.js';
import { DomainEvent, Membership, Organization } from '../models/core.js';
import { Application, Job, JoiningPlan } from '../models/hiring.js';
import { Automation, AutomationRun } from '../models/ops.js';
import { Attendance, LeaveBalance, LeaveRequest, LeaveType, Person } from '../models/people.js';
import { notifyRoles, notifyUser, systemAudit } from './audit.js';
import { emit } from './events.js';
import { meter } from './metering.js';
import { scoreApplication } from './scoring.js';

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
  module: 'hiring' | 'onboarding' | 'leave';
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
      app.set('score', score);
      if (app.stage === 'applied') {
        app.stage = 'screening';
        app.history.push({ stage: 'screening', at: new Date(), byName: 'Automation', note: `Scored ${score.total}/100` });
      }
      await app.save();
      meter(orgId.toString(), { resumesScored: 1 });
      step('Read resume', `${parsed.skills.length} skills, ${parsed.years} years found`);
      step('Scored against job', `${score.total}/100${score.passedFilters ? ', meets every requirement' : ', misses a requirement'}`);
      if (score.total >= (settings.notifyAbove ?? 70)) {
        const p = await Person.findById(app.personId).lean();
        await notifyRoles(orgId, ['hr', 'company_admin'], `Strong match: ${p?.name}`, `${score.total}/100 for ${job?.title}`, `/company/hiring/${app.jobId}`);
        step('Told recruiters', 'Strong match notification sent');
      }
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
      await notifyUser(orgId, await userOf(orgId, app.personId), `${job?.title}: update`, msg, '/candidate');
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
      await notifyUser(orgId, await userOf(orgId, app.personId), 'Welcome aboard!', 'Your joining plan is ready. Start with your documents.', '/joining');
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
      await notifyUser(orgId, await userOf(orgId, person._id), 'You are now an employee', 'Your employee portal, attendance and leave are ready.', '/employee');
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
        await notifyUser(orgId, await userOf(orgId, lr.approverPersonId), `Leave request from ${p?.name}`, `${lr.days} day(s), ${lr.from} to ${lr.to}`, '/employee/approvals');
        step('Sent to manager', 'Approval request delivered');
      } else {
        await notifyRoles(orgId, ['hr'], `Leave request from ${p?.name}`, `${lr.days} day(s). No manager on record.`, '/company/leave');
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
      await notifyUser(orgId, await userOf(orgId, lr.personId), 'Leave approved', `${lr.from} to ${lr.to}`, '/employee/leave');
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
      await notifyRoles(orgId, ['hr'], `${stuck.length} leave request(s) waiting too long`, 'Managers have not answered. Please decide.', '/company/leave');
      step('Escalated to HR', `${stuck.length} request(s)`);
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

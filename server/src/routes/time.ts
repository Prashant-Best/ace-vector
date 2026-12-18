import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { can, requireOrg, requirePerm } from '../auth/session.js';
import { badRequest, dayKey, forbidden, HttpError, notFound, parse, workingDaysBetween } from '../lib/http.js';
import { Organization } from '../models/core.js';
import { Attendance, LeaveBalance, LeaveRequest, LeaveType, Person } from '../models/people.js';
import { audit, notifyUser } from '../services/audit.js';
import { emit } from '../services/events.js';
import { isInTeam, reportIds } from '../services/people.js';

export const timeRouter = Router();

function minutesOfDay(d: Date, tz: string) {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d).split(':').map(Number);
  return h * 60 + m;
}

timeRouter.post('/attendance/check-in', async (req, res) => {
  const a = requirePerm(req, 'attendance.self');
  if (!a.personId) throw forbidden('No employee record');
  const org = await Organization.findById(a.orgId).lean();
  const tz = org?.settings?.timezone ?? 'Asia/Kolkata';
  const date = dayKey(new Date(), tz);
  const existing = await Attendance.findOne({ orgId: a.orgId, personId: a.personId, date }).lean();
  if (existing?.checkIn) throw new HttpError(409, 'ALREADY', 'You have already checked in today');
  if (existing?.status === 'on_leave') throw new HttpError(409, 'ON_LEAVE', 'You are on approved leave today');
  const [sh, sm] = (org?.settings?.workStart ?? '09:30').split(':').map(Number);
  const late = minutesOfDay(new Date(), tz) > sh * 60 + sm + (org?.settings?.graceMinutes ?? 15);
  const rec = await Attendance.findOneAndUpdate(
    { orgId: a.orgId, personId: a.personId, date },
    { $set: { checkIn: new Date(), status: late ? 'late' : 'present', source: 'web' } },
    { upsert: true, returnDocument: 'after' },
  );
  res.json({ attendance: rec });
});

timeRouter.post('/attendance/check-out', async (req, res) => {
  const a = requirePerm(req, 'attendance.self');
  const org = await Organization.findById(a.orgId).lean();
  const date = dayKey(new Date(), org?.settings?.timezone ?? 'Asia/Kolkata');
  const rec = await Attendance.findOne({ orgId: a.orgId, personId: a.personId, date });
  if (!rec?.checkIn) throw badRequest('Check in first');
  if (rec.checkOut) throw new HttpError(409, 'ALREADY', 'You have already checked out today');
  rec.checkOut = new Date();
  const hours = (rec.checkOut.getTime() - rec.checkIn.getTime()) / 3600_000;
  if (hours < (org?.settings?.halfDayHours ?? 4)) rec.status = 'half_day';
  await rec.save();
  res.json({ attendance: rec });
});

timeRouter.get('/attendance/me', async (req, res) => {
  const a = requirePerm(req, 'attendance.self');
  const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : dayKey().slice(0, 7);
  const records = await Attendance.find({ orgId: a.orgId, personId: a.personId, date: { $regex: `^${month}` } }).sort({ date: 1 }).lean();
  const today = await Attendance.findOne({ orgId: a.orgId, personId: a.personId, date: dayKey() }).lean();
  const summary = records.reduce<Record<string, number>>((acc, r) => ((acc[r.status] = (acc[r.status] ?? 0) + 1), acc), {});
  res.json({ month, records, today, summary });
});

/** Who is in today: the manager's team, or everyone for HR. */
timeRouter.get('/attendance/day', async (req, res) => {
  const a = requirePerm(req, 'attendance.read.team', 'attendance.read.all');
  const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : dayKey();
  const all = can(a, 'attendance.read.all') && req.query.scope !== 'team';
  const ids = all ? null : await reportIds(a.orgId, a.personId);
  const personFilter: Record<string, unknown> = { orgId: a.orgId, status: 'employee', ...(ids ? { _id: { $in: ids } } : {}) };
  const [people, recs] = await Promise.all([
    Person.find(personFilter, { name: 1, designation: 1, departmentId: 1 }).sort({ name: 1 }).limit(500).lean(),
    Attendance.find({ orgId: a.orgId, date, ...(ids ? { personId: { $in: ids } } : {}) }).lean(),
  ]);
  const rows = people.map((p) => {
    const r = recs.find((x) => x.personId.equals(p._id));
    return { personId: p._id, name: p.name, designation: p.designation, status: r?.status ?? 'not_in', checkIn: r?.checkIn, checkOut: r?.checkOut };
  });
  const counts = rows.reduce<Record<string, number>>((acc, r) => ((acc[r.status] = (acc[r.status] ?? 0) + 1), acc), {});
  res.json({ date, total: rows.length, counts, rows });
});

// ---------------- Leave ----------------

timeRouter.get('/leave/types', async (req, res) => {
  const a = requireOrg(req);
  res.json({ types: await LeaveType.find({ orgId: a.orgId }).lean() });
});

timeRouter.get('/leave/balances/me', async (req, res) => {
  const a = requirePerm(req, 'leave.self');
  const year = new Date().getFullYear();
  const [balances, types, pending] = await Promise.all([
    LeaveBalance.find({ orgId: a.orgId, personId: a.personId, year }).lean(),
    LeaveType.find({ orgId: a.orgId }).lean(),
    LeaveRequest.aggregate([{ $match: { orgId: a.orgId, personId: a.personId, status: 'pending' } }, { $group: { _id: '$typeId', days: { $sum: '$days' } } }]),
  ]);
  res.json({
    balances: types.map((t) => {
      const b = balances.find((x) => x.typeId.equals(t._id));
      const p = pending.find((x) => x._id.equals(t._id))?.days ?? 0;
      return { typeId: t._id, name: t.name, code: t.code, color: t.color, allowed: b?.allowed ?? t.daysPerYear, used: b?.used ?? 0, pending: p };
    }),
  });
});

timeRouter.post('/leave/requests', async (req, res) => {
  const a = requirePerm(req, 'leave.self');
  if (!a.personId) throw forbidden('No employee record');
  const body = parse(
    z.object({ typeId: z.string(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reason: z.string().max(500).optional() }),
    req.body,
  );
  if (body.to < body.from) throw badRequest('End date is before start date');
  const days = workingDaysBetween(body.from, body.to).length;
  if (!days) throw badRequest('Those dates are all weekends');
  const type = await LeaveType.findOne({ _id: body.typeId, orgId: a.orgId }).lean();
  if (!type) throw notFound('Leave type not found');
  const overlap = await LeaveRequest.findOne({ orgId: a.orgId, personId: a.personId, status: { $in: ['pending', 'approved'] }, from: { $lte: body.to }, to: { $gte: body.from } }).lean();
  if (overlap) throw new HttpError(409, 'OVERLAP', 'You already have leave on some of these days');
  const bal = await LeaveBalance.findOne({ orgId: a.orgId, personId: a.personId, typeId: type._id, year: Number(body.from.slice(0, 4)) }).lean();
  const allowed = bal?.allowed ?? type.daysPerYear;
  if (allowed != null) {
    const pend = await LeaveRequest.aggregate([{ $match: { orgId: a.orgId, personId: a.personId, typeId: type._id, status: 'pending' } }, { $group: { _id: null, d: { $sum: '$days' } } }]);
    const left = allowed - (bal?.used ?? 0) - (pend[0]?.d ?? 0);
    if (days > left) throw badRequest(`Only ${left} ${type.name} day(s) left`);
  }
  const me = await Person.findById(a.personId).lean();
  const lr = await LeaveRequest.create({ orgId: a.orgId, personId: a.personId, typeId: type._id, from: body.from, to: body.to, days, reason: body.reason, approverPersonId: me?.managerId });
  await emit(a.orgId, 'leave.requested', { leaveId: String(lr._id) });
  res.status(201).json({ request: lr });
});

timeRouter.get('/leave/requests/mine', async (req, res) => {
  const a = requirePerm(req, 'leave.self');
  const items = await LeaveRequest.find({ orgId: a.orgId, personId: a.personId }).sort({ createdAt: -1 }).limit(50).populate('typeId', 'name code color').lean();
  res.json({ items });
});

timeRouter.post('/leave/requests/:id/cancel', async (req, res) => {
  const a = requirePerm(req, 'leave.self');
  const lr = await LeaveRequest.findOneAndUpdate({ _id: req.params.id, orgId: a.orgId, personId: a.personId, status: 'pending' }, { status: 'cancelled' }, { returnDocument: 'after' });
  if (!lr) throw notFound('No pending request to cancel');
  res.json({ request: lr });
});

timeRouter.get('/leave/approvals', async (req, res) => {
  const a = requirePerm(req, 'leave.approve.team', 'leave.approve.all');
  const status = req.query.status === 'decided' ? { $in: ['approved', 'rejected'] } : 'pending';
  const filter: Record<string, unknown> = { orgId: a.orgId, status };
  if (!can(a, 'leave.approve.all') || req.query.scope === 'team') filter.personId = { $in: await reportIds(a.orgId, a.personId) };
  const items = await LeaveRequest.find(filter).sort({ createdAt: status === 'pending' ? 1 : -1 }).limit(100).populate('personId', 'name designation').populate('typeId', 'name code color').lean();
  res.json({ items });
});

timeRouter.post('/leave/requests/:id/decide', async (req, res) => {
  const a = requirePerm(req, 'leave.approve.team', 'leave.approve.all');
  const body = parse(z.object({ decision: z.enum(['approved', 'rejected']), note: z.string().max(300).optional() }), req.body);
  const lr = await LeaveRequest.findOne({ _id: req.params.id, orgId: a.orgId });
  if (!lr) throw notFound('Request not found');
  if (lr.status !== 'pending') throw new HttpError(409, 'DECIDED', 'This request was already decided');
  if (a.personId?.equals(lr.personId)) throw forbidden('You cannot approve your own leave');
  const allowed = can(a, 'leave.approve.all') || (await isInTeam(a.orgId, a.personId, lr.personId as Types.ObjectId));
  if (!allowed) throw forbidden('This person is not in your team');
  lr.status = body.decision;
  lr.note = body.note;
  lr.decidedByUserId = a.userId;
  lr.decidedAt = new Date();
  await lr.save();
  if (body.decision === 'approved') {
    // A leave in a new year creates that year's balance with the normal allowance.
    const type = await LeaveType.findById(lr.typeId).lean();
    await LeaveBalance.updateOne(
      { orgId: a.orgId, personId: lr.personId, typeId: lr.typeId, year: Number(lr.from.slice(0, 4)) },
      { $inc: { used: lr.days }, $setOnInsert: { allowed: type?.daysPerYear ?? null } },
      { upsert: true },
    );
  }
  if (body.decision === 'rejected') {
    const p = await Person.findById(lr.personId, { userId: 1 }).lean();
    await notifyUser(a.orgId, p?.userId, 'Leave not approved', `${lr.from} to ${lr.to}${body.note ? `. Note from ${a.name}: ${body.note}` : `, decided by ${a.name}`}`, '/employee/leave', { email: true, kind: 'leave' });
  }
  await emit(a.orgId, body.decision === 'approved' ? 'leave.approved' : 'leave.rejected', { leaveId: String(lr._id) });
  await audit(a, `leave.${body.decision}`, String(lr._id));
  res.json({ request: lr });
});

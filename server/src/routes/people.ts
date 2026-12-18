import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { can, requireOrg, requirePerm } from '../auth/session.js';
import { forbidden, notFound, parse } from '../lib/http.js';
import { AuditLog, Department, Notification } from '../models/core.js';
import { Person } from '../models/people.js';
import { audit } from '../services/audit.js';
import { isInTeam, reportIds } from '../services/people.js';

export const peopleRouter = Router();

const BASIC = { name: 1, email: 1, designation: 1, departmentId: 1, location: 1, status: 1, managerId: 1 };

peopleRouter.get('/people', async (req, res) => {
  const a = requirePerm(req, 'people.read.basic', 'people.read.team', 'people.read.all');
  const q = parse(
    z.object({
      status: z.enum(['candidate', 'joiner', 'employee', 'alumni']).optional(),
      q: z.string().max(80).optional(),
      departmentId: z.string().optional(),
      scope: z.enum(['all', 'team']).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(25),
    }),
    req.query,
  );
  const filter: Record<string, unknown> = { orgId: a.orgId, status: q.status ?? 'employee' };
  if (q.status === 'candidate' && !can(a, 'hiring.read')) throw forbidden();
  if (q.departmentId) filter.departmentId = q.departmentId;
  if (q.q) filter.$or = [{ name: { $regex: escape(q.q), $options: 'i' } }, { email: { $regex: escape(q.q), $options: 'i' } }, { designation: { $regex: escape(q.q), $options: 'i' } }];
  const teamOnly = q.scope === 'team' || (!can(a, 'people.read.all') && can(a, 'people.read.team') && q.scope !== 'all');
  if (teamOnly && q.scope === 'team') filter._id = { $in: await reportIds(a.orgId, a.personId) };
  const full = can(a, 'people.read.all') || (q.scope === 'team' && can(a, 'people.read.team'));
  const [items, total] = await Promise.all([
    Person.find(filter, full ? {} : BASIC).sort({ name: 1 }).skip((q.page - 1) * q.limit).limit(q.limit).lean(),
    Person.countDocuments(filter),
  ]);
  res.json({ items, total, page: q.page, limit: q.limit, full });
});

peopleRouter.get('/people/:id', async (req, res) => {
  const a = requirePerm(req, 'people.read.basic', 'people.read.team', 'people.read.all');
  const id = new Types.ObjectId(String(req.params.id));
  const self = a.personId?.equals(id);
  const full = self || can(a, 'people.read.all') || (can(a, 'people.read.team') && (await isInTeam(a.orgId, a.personId, id)));
  const p = await Person.findOne({ _id: id, orgId: a.orgId }, full ? {} : BASIC).lean();
  if (!p) throw notFound('Person not found');
  const [manager, dept, reports] = await Promise.all([
    p.managerId ? Person.findById(p.managerId, { name: 1, designation: 1 }).lean() : null,
    p.departmentId ? Department.findById(p.departmentId).lean() : null,
    Person.find({ orgId: a.orgId, managerId: id, status: 'employee' }, { name: 1, designation: 1 }).sort({ name: 1 }).lean(),
  ]);
  res.json({ person: p, manager, department: dept, reports, full });
});

const personInput = z.object({
  name: z.string().min(2).max(100),
  email: z.email(),
  phone: z.string().max(20).optional(),
  designation: z.string().max(100).optional(),
  departmentId: z.string().optional(),
  managerId: z.string().optional(),
  location: z.string().max(60).optional(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

peopleRouter.post('/people', async (req, res) => {
  const a = requirePerm(req, 'people.write');
  const body = parse(personInput, req.body);
  const count = await Person.countDocuments({ orgId: a.orgId, employeeCode: { $exists: true } });
  const p = await Person.create({ ...body, orgId: a.orgId, status: 'employee', employeeCode: `AV${String(count + 1001).padStart(5, '0')}` });
  await audit(a, 'person.create', p.name);
  res.status(201).json({ person: p });
});

peopleRouter.patch('/people/:id', async (req, res) => {
  const a = requirePerm(req, 'people.write');
  const body = parse(personInput.partial().extend({ status: z.enum(['employee', 'alumni']).optional(), exitDate: z.string().optional() }), req.body);
  const p = await Person.findOneAndUpdate({ _id: req.params.id, orgId: a.orgId }, body, { returnDocument: 'after' });
  if (!p) throw notFound('Person not found');
  await audit(a, 'person.update', p.name, Object.keys(body));
  res.json({ person: p });
});

peopleRouter.get('/departments', async (req, res) => {
  const a = requireOrg(req);
  const [depts, counts] = await Promise.all([
    Department.find({ orgId: a.orgId }).sort({ name: 1 }).lean(),
    Person.aggregate([{ $match: { orgId: a.orgId, status: 'employee' } }, { $group: { _id: '$departmentId', n: { $sum: 1 } } }]),
  ]);
  res.json({ departments: depts.map((d) => ({ ...d, headcount: counts.find((c) => String(c._id) === String(d._id))?.n ?? 0 })) });
});

/** Org chart, one level at a time: top of the company, or the direct reports of a manager. */
peopleRouter.get('/org-chart', async (req, res) => {
  const a = requirePerm(req, 'people.read.basic');
  const managerId = typeof req.query.managerId === 'string' ? new Types.ObjectId(req.query.managerId) : null;
  const people = await Person.find({ orgId: a.orgId, status: 'employee', managerId: managerId ?? { $exists: false } }, BASIC).sort({ name: 1 }).lean();
  const counts = await Person.aggregate([{ $match: { orgId: a.orgId, status: 'employee', managerId: { $in: people.map((p) => p._id) } } }, { $group: { _id: '$managerId', n: { $sum: 1 } } }]);
  res.json({ nodes: people.map((p) => ({ ...p, reports: counts.find((c) => c._id.equals(p._id))?.n ?? 0 })) });
});

peopleRouter.get('/notifications', async (req, res) => {
  const a = requireOrg(req);
  const [items, unread] = await Promise.all([
    Notification.find({ orgId: a.orgId, userId: a.userId }).sort({ createdAt: -1 }).limit(30).lean(),
    Notification.countDocuments({ orgId: a.orgId, userId: a.userId, readAt: null }),
  ]);
  res.json({ items, unread });
});

peopleRouter.post('/notifications/read-all', async (req, res) => {
  const a = requireOrg(req);
  await Notification.updateMany({ orgId: a.orgId, userId: a.userId, readAt: null }, { readAt: new Date() });
  res.json({ ok: true });
});

peopleRouter.get('/audit', async (req, res) => {
  const a = requirePerm(req, 'audit.read');
  const items = await AuditLog.find({ orgId: a.orgId }).sort({ at: -1 }).limit(100).lean();
  res.json({ items });
});

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

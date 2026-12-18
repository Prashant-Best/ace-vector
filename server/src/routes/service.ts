import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { can, requirePerm, type AuthContext } from '../auth/session.js';
import { badRequest, forbidden, notFound, parse } from '../lib/http.js';
import { Person } from '../models/people.js';
import { Asset, ASSET_STATUS, ASSET_TYPES, nextTicketNumber, TEAM_FOR, Ticket, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUS } from '../models/service.js';
import { audit, notifyUser } from '../services/audit.js';
import { emit } from '../services/events.js';

export const serviceRouter = Router();

type OrgAuth = AuthContext & { orgId: Types.ObjectId };
const PERSON = 'name designation email';

// ======================= Assets =======================

const TAG_PREFIX: Record<string, string> = { laptop: 'LAP', monitor: 'MON', phone: 'PHN', headset: 'HDS', access_card: 'CRD', other: 'OTH' };

async function nextTag(orgId: Types.ObjectId, type: string) {
  const prefix = `AV-${TAG_PREFIX[type]}-`;
  const last = await Asset.findOne({ orgId, tag: { $regex: `^${prefix}` } }, { tag: 1 }).sort({ tag: -1 }).lean();
  const n = last ? Number(last.tag.slice(prefix.length)) + 1 : 1;
  return prefix + String(n).padStart(4, '0');
}

serviceRouter.get('/assets/summary', async (req, res) => {
  const a = requirePerm(req, 'assets.read', 'assets.manage');
  const [byStatus, byType, value] = await Promise.all([
    Asset.aggregate([{ $match: { orgId: a.orgId } }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Asset.aggregate([{ $match: { orgId: a.orgId, status: { $ne: 'retired' } } }, { $group: { _id: { type: '$type', status: '$status' }, n: { $sum: 1 } } }]),
    Asset.aggregate([{ $match: { orgId: a.orgId, status: { $ne: 'retired' } } }, { $group: { _id: null, inr: { $sum: '$costInr' } } }]),
  ]);
  const soon = new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10);
  const warrantyEnding = await Asset.countDocuments({ orgId: a.orgId, status: { $nin: ['retired'] }, warrantyUntil: { $lte: soon, $gte: new Date().toISOString().slice(0, 10) } });
  const types = ASSET_TYPES.map((t) => {
    const rows = byType.filter((x) => x._id.type === t);
    const n = (s: string) => rows.find((x) => x._id.status === s)?.n ?? 0;
    return { type: t, inStock: n('in_stock'), reserved: n('reserved'), assigned: n('assigned'), repair: n('repair') };
  }).filter((t) => t.inStock + t.reserved + t.assigned + t.repair > 0);
  res.json({
    status: Object.fromEntries(ASSET_STATUS.map((s) => [s, byStatus.find((x) => x._id === s)?.n ?? 0])),
    types,
    valueInr: value[0]?.inr ?? 0,
    warrantyEnding,
  });
});

serviceRouter.get('/assets', async (req, res) => {
  const a = requirePerm(req, 'assets.read', 'assets.manage');
  const q = parse(
    z.object({ status: z.enum(ASSET_STATUS).optional(), type: z.enum(ASSET_TYPES).optional(), q: z.string().max(80).optional(), page: z.coerce.number().int().min(1).default(1) }),
    req.query,
  );
  const filter: Record<string, unknown> = { orgId: a.orgId };
  if (q.status) filter.status = q.status;
  else filter.status = { $ne: 'retired' };
  if (q.type) filter.type = q.type;
  if (q.q) {
    const rx = new RegExp(q.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const people = await Person.find({ orgId: a.orgId, name: rx }, { _id: 1 }).limit(50).lean();
    filter.$or = [{ tag: rx }, { name: rx }, { serial: rx }, { assignedTo: { $in: people.map((p) => p._id) } }, { reservedFor: { $in: people.map((p) => p._id) } }];
  }
  const size = 30;
  const [items, total] = await Promise.all([
    Asset.find(filter).sort({ tag: 1 }).skip((q.page - 1) * size).limit(size).populate('assignedTo', PERSON).populate('reservedFor', PERSON).lean(),
    Asset.countDocuments(filter),
  ]);
  res.json({ items, total, page: q.page, pages: Math.max(1, Math.ceil(total / size)) });
});

serviceRouter.get('/assets/me', async (req, res) => {
  const a = requirePerm(req, 'assets.self');
  if (!a.personId) return res.json({ items: [] });
  const items = await Asset.find({ orgId: a.orgId, $or: [{ assignedTo: a.personId }, { reservedFor: a.personId }] }).sort({ type: 1 }).lean();
  res.json({ items });
});

serviceRouter.get('/assets/:id', async (req, res) => {
  const a = requirePerm(req, 'assets.read', 'assets.manage');
  const asset = await Asset.findOne({ _id: req.params.id, orgId: a.orgId }).populate('assignedTo', PERSON).populate('reservedFor', PERSON).lean();
  if (!asset) throw notFound('Asset not found');
  const tickets = await Ticket.find({ orgId: a.orgId, assetId: asset._id }, { number: 1, subject: 1, status: 1, createdAt: 1 }).sort({ createdAt: -1 }).limit(10).lean();
  res.json({ asset, tickets });
});

serviceRouter.post('/assets', async (req, res) => {
  const a = requirePerm(req, 'assets.manage');
  const body = parse(
    z.object({
      type: z.enum(ASSET_TYPES),
      name: z.string().min(2).max(120),
      serial: z.string().max(80).optional(),
      purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      warrantyUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      costInr: z.number().min(0).max(10_000_000).optional(),
      quantity: z.number().int().min(1).max(50).default(1),
    }),
    req.body,
  );
  const { quantity, ...data } = body;
  const created = [];
  for (let i = 0; i < quantity; i++) {
    created.push(await Asset.create({ ...data, orgId: a.orgId, tag: await nextTag(a.orgId, data.type), history: [{ action: 'Added to stock', byName: a.name }] }));
  }
  await audit(a, 'asset.create', `${quantity} × ${data.name}`);
  res.status(201).json({ items: created });
});

async function loadAsset(a: OrgAuth, id: string) {
  const asset = await Asset.findOne({ _id: id, orgId: a.orgId });
  if (!asset) throw notFound('Asset not found');
  return asset;
}

serviceRouter.post('/assets/:id/assign', async (req, res) => {
  const a = requirePerm(req, 'assets.manage');
  const { personId, note } = parse(z.object({ personId: z.string(), note: z.string().max(300).optional() }), req.body);
  const asset = await loadAsset(a, String(req.params.id));
  if (!['in_stock', 'reserved'].includes(asset.status)) throw badRequest('Only items in stock or kept for someone can be handed over');
  const person = await Person.findOne({ _id: personId, orgId: a.orgId, status: { $in: ['employee', 'joiner'] } }).lean();
  if (!person) throw notFound('Person not found');
  asset.status = 'assigned';
  asset.assignedTo = person._id;
  asset.reservedFor = undefined;
  asset.history.push({ action: `Handed to ${person.name}`, byName: a.name, note });
  await asset.save();
  await audit(a, 'asset.assign', `${asset.tag} → ${person.name}`);
  if (person.userId) await notifyUser(a.orgId, person.userId, `${asset.name} is now yours`, `Asset ${asset.tag}. Raise a helpdesk ticket if anything is wrong with it.`, '/help', { email: true, kind: 'asset' });
  res.json({ asset });
});

serviceRouter.post('/assets/:id/return', async (req, res) => {
  const a = requirePerm(req, 'assets.manage');
  const { condition, note } = parse(z.object({ condition: z.enum(['good', 'needs_repair', 'retire']), note: z.string().max(300).optional() }), req.body);
  const asset = await loadAsset(a, String(req.params.id));
  if (!asset.assignedTo && !asset.reservedFor) throw badRequest('This item is not with anyone');
  const who = await Person.findById(asset.assignedTo ?? asset.reservedFor).lean();
  asset.status = condition === 'good' ? 'in_stock' : condition === 'needs_repair' ? 'repair' : 'retired';
  asset.assignedTo = undefined;
  asset.reservedFor = undefined;
  asset.history.push({ action: `Returned by ${who?.name ?? 'someone'} (${condition.replace('_', ' ')})`, byName: a.name, note });
  await asset.save();
  await audit(a, 'asset.return', asset.tag, { condition });
  res.json({ asset });
});

serviceRouter.patch('/assets/:id', async (req, res) => {
  const a = requirePerm(req, 'assets.manage');
  const body = parse(z.object({ status: z.enum(['in_stock', 'repair', 'retired']), note: z.string().max(300).optional() }), req.body);
  const asset = await loadAsset(a, String(req.params.id));
  if (asset.assignedTo || asset.reservedFor) throw badRequest('Take the item back first');
  const label = { in_stock: 'Back in stock', repair: 'Sent for repair', retired: 'Retired' }[body.status];
  asset.status = body.status;
  asset.history.push({ action: label, byName: a.name, note: body.note });
  await asset.save();
  await audit(a, 'asset.status', asset.tag, body);
  res.json({ asset });
});

// ======================= Helpdesk =======================

/** Teams this person answers for: IT staff see IT tickets, HR see HR tickets, admins see both. */
function teamsOf(a: OrgAuth): ('it' | 'hr')[] {
  if (!can(a, 'helpdesk.handle')) return [];
  if (a.role === 'company_admin') return ['it', 'hr'];
  if (a.role === 'it') return ['it'];
  return ['hr'];
}

serviceRouter.get('/tickets', async (req, res) => {
  const a = requirePerm(req, 'helpdesk.self', 'helpdesk.handle');
  const q = parse(
    z.object({ view: z.enum(['mine', 'queue']).default('mine'), status: z.enum(['active', 'done', 'all']).default('active'), mineOnly: z.enum(['1', '0']).optional() }),
    req.query,
  );
  const filter: Record<string, unknown> = { orgId: a.orgId };
  if (q.view === 'queue') {
    const teams = teamsOf(a);
    if (!teams.length) throw forbidden();
    filter.team = { $in: teams };
    if (q.mineOnly === '1') filter.assigneeUserId = a.userId;
  } else {
    if (!a.personId) return res.json({ items: [] });
    filter.requesterPersonId = a.personId;
  }
  if (q.status === 'active') filter.status = { $in: ['open', 'in_progress', 'waiting'] };
  if (q.status === 'done') filter.status = { $in: ['resolved', 'closed'] };
  const items = await Ticket.find(filter, { comments: 0 })
    .sort(q.view === 'queue' && q.status === 'active' ? { breached: -1, dueAt: 1 } : { updatedAt: -1 })
    .limit(100)
    .populate('requesterPersonId', PERSON)
    .lean();
  res.json({ items });
});

serviceRouter.get('/tickets/stats', async (req, res) => {
  const a = requirePerm(req, 'helpdesk.handle');
  const teams = teamsOf(a);
  const base = { orgId: a.orgId, team: { $in: teams } };
  const since = new Date(Date.now() - 30 * 86400_000);
  const [open, breached, unassigned, resolved30, byCategory] = await Promise.all([
    Ticket.countDocuments({ ...base, status: { $in: ['open', 'in_progress', 'waiting'] } }),
    Ticket.countDocuments({ ...base, status: { $in: ['open', 'in_progress', 'waiting'] }, breached: true }),
    Ticket.countDocuments({ ...base, status: 'open', assigneeUserId: null }),
    Ticket.find({ ...base, resolvedAt: { $gte: since } }, { createdAt: 1, resolvedAt: 1, dueAt: 1, firstResponseAt: 1 }).lean(),
    Ticket.aggregate([{ $match: { ...base, createdAt: { $gte: since } } }, { $group: { _id: '$category', n: { $sum: 1 } } }]),
  ]);
  const hours = resolved30.map((t) => (t.resolvedAt!.getTime() - t.createdAt!.getTime()) / 3600_000).sort((x, y) => x - y);
  const onTime = resolved30.filter((t) => t.dueAt && t.resolvedAt! <= t.dueAt).length;
  res.json({
    open,
    breached,
    unassigned,
    resolved30d: resolved30.length,
    medianResolveHours: hours.length ? Math.round(hours[Math.floor(hours.length / 2)] * 10) / 10 : null,
    onTimePct: resolved30.length ? Math.round((onTime / resolved30.length) * 100) : null,
    byCategory: Object.fromEntries(byCategory.map((c) => [c._id, c.n])),
  });
});

async function loadTicket(a: OrgAuth, id: string) {
  const t = await Ticket.findOne({ _id: id, orgId: a.orgId });
  if (!t) throw notFound('Ticket not found');
  const isRequester = !!a.personId && t.requesterPersonId.equals(a.personId);
  const isHandler = teamsOf(a).includes(t.team as 'it' | 'hr');
  if (!isRequester && !isHandler) throw notFound('Ticket not found');
  return { t, isRequester, isHandler };
}

serviceRouter.get('/tickets/:id', async (req, res) => {
  const a = requirePerm(req, 'helpdesk.self', 'helpdesk.handle');
  const { t, isHandler } = await loadTicket(a, String(req.params.id));
  await t.populate('requesterPersonId', PERSON + ' departmentId');
  await t.populate('assetId', 'tag name type status');
  const ticket = t.toObject();
  // Requesters never see internal notes.
  const comments = isHandler ? ticket.comments : ticket.comments.filter((c) => !c.internal);
  const requesterAssets = isHandler ? await Asset.find({ orgId: a.orgId, assignedTo: t.requesterPersonId }, { tag: 1, name: 1, type: 1 }).lean() : [];
  res.json({ ticket: { ...ticket, comments }, isHandler, requesterAssets });
});

serviceRouter.post('/tickets', async (req, res) => {
  const a = requirePerm(req, 'helpdesk.self');
  if (!a.personId) throw forbidden('No employee record');
  const body = parse(
    z.object({
      category: z.enum(TICKET_CATEGORIES),
      subject: z.string().trim().min(4).max(140),
      description: z.string().trim().max(4000).optional(),
      priority: z.enum(TICKET_PRIORITIES).default('normal'),
      assetId: z.string().optional(),
    }),
    req.body,
  );
  let assetId: Types.ObjectId | undefined;
  if (body.assetId) {
    const asset = await Asset.findOne({ _id: body.assetId, orgId: a.orgId, assignedTo: a.personId }).lean();
    if (!asset) throw badRequest('That item is not assigned to you');
    assetId = asset._id;
  }
  const t = await Ticket.create({
    ...body,
    assetId,
    orgId: a.orgId,
    number: await nextTicketNumber(a.orgId),
    team: TEAM_FOR[body.category],
    requesterPersonId: a.personId,
    requesterUserId: a.userId,
  });
  await emit(a.orgId, 'ticket.created', { ticketId: t._id.toString() });
  res.status(201).json({ ticket: t });
});

serviceRouter.post('/tickets/:id/comments', async (req, res) => {
  const a = requirePerm(req, 'helpdesk.self', 'helpdesk.handle');
  const body = parse(z.object({ text: z.string().trim().min(1).max(4000), internal: z.boolean().default(false) }), req.body);
  const { t, isHandler, isRequester } = await loadTicket(a, String(req.params.id));
  if (body.internal && !isHandler) throw forbidden('Only the support team can add internal notes');
  t.comments.push({ byName: a.name, byUserId: a.userId, text: body.text, internal: body.internal, kind: body.internal ? 'note' : 'reply' });
  if (isHandler && !body.internal) {
    t.firstResponseAt ??= new Date();
    if (t.status === 'open') t.status = 'in_progress';
    if (!t.assigneeUserId) {
      t.assigneeUserId = a.userId;
      t.assigneeName = a.name;
    }
    await notifyUser(a.orgId, t.requesterUserId, `Reply on TKT-${t.number}`, body.text.slice(0, 140), '/help', { email: true, kind: 'ticket' });
  } else if (isRequester) {
    if (t.status === 'waiting') t.status = 'in_progress';
    if (['resolved'].includes(t.status)) t.status = 'in_progress';
    if (t.assigneeUserId) await notifyUser(a.orgId, t.assigneeUserId, `${a.name} replied on TKT-${t.number}`, body.text.slice(0, 140), '/company/helpdesk');
  }
  await t.save();
  res.json({ ok: true });
});

serviceRouter.patch('/tickets/:id', async (req, res) => {
  const a = requirePerm(req, 'helpdesk.self', 'helpdesk.handle');
  const body = parse(
    z.object({ status: z.enum(TICKET_STATUS).optional(), priority: z.enum(TICKET_PRIORITIES).optional(), assignToMe: z.boolean().optional(), note: z.string().max(1000).optional() }),
    req.body,
  );
  const { t, isHandler, isRequester } = await loadTicket(a, String(req.params.id));
  if (!isHandler) {
    // A requester may only close their own ticket, or reopen it after it was resolved.
    if (!isRequester || body.priority || body.assignToMe || !body.status || !['closed', 'open'].includes(body.status)) throw forbidden();
    if (body.status === 'open' && t.status !== 'resolved') throw badRequest('Only a resolved ticket can be reopened');
  }
  const before = t.status;
  if (body.assignToMe) {
    t.assigneeUserId = a.userId;
    t.assigneeName = a.name;
    if (t.status === 'open') t.status = 'in_progress';
    t.firstResponseAt ??= new Date();
    t.comments.push({ byName: 'System', text: `${a.name} picked this up`, kind: 'system' });
  }
  if (body.priority && body.priority !== t.priority) {
    t.comments.push({ byName: 'System', text: `${a.name} changed priority from ${t.priority} to ${body.priority}`, kind: 'system' });
    t.priority = body.priority;
  }
  if (body.status && body.status !== t.status) {
    t.status = body.status;
    const verbs: Record<string, string> = { resolved: 'marked this resolved', closed: 'closed this', open: 'reopened this', waiting: 'is waiting for a reply', in_progress: 'is working on this' };
    t.comments.push({ byName: 'System', text: `${a.name} ${verbs[body.status]}${body.note ? `: ${body.note}` : ''}`, kind: 'system' });
    if (body.status === 'resolved') t.resolvedAt = new Date();
    if (body.status === 'open') {
      t.resolvedAt = undefined;
      t.breached = false;
    }
  }
  await t.save();
  if (t.status === 'resolved' && before !== 'resolved') {
    await notifyUser(a.orgId, t.requesterUserId, `TKT-${t.number} resolved`, `${t.subject}. Reply if it is not fixed.`, '/help', { email: true, kind: 'ticket' });
    await emit(a.orgId, 'ticket.resolved', { ticketId: t._id.toString() });
  }
  if (isHandler) await audit(a, 'ticket.update', `TKT-${t.number}`, body);
  res.json({ ticket: t });
});

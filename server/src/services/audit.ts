import type { Types } from 'mongoose';
import type { AuthContext } from '../auth/session.js';
import { AuditLog, Membership, Notification, type Role } from '../models/core.js';
import { emailUser } from './email.js';

/** Pass { email: true } to also send the notification by email. */
export interface NotifyOpts { email?: boolean; kind?: string }

export async function audit(a: Pick<AuthContext, 'userId' | 'name'> & { orgId: Types.ObjectId | null }, action: string, target?: string, meta?: unknown) {
  await AuditLog.create({ orgId: a.orgId, actorUserId: a.userId, actorName: a.name, action, target, meta });
}

export async function systemAudit(orgId: Types.ObjectId, action: string, target?: string, meta?: unknown) {
  await AuditLog.create({ orgId, actorName: 'Automation', action, target, meta });
}

export async function notifyUser(orgId: Types.ObjectId, userId: Types.ObjectId | null | undefined, title: string, body?: string, link?: string, opts: NotifyOpts = {}) {
  if (!userId) return;
  await Notification.create({ orgId, userId, title, body, link });
  if (opts.email) await emailUser(orgId, userId, title, body, link, opts.kind);
}

/** Notify everyone in the organization holding one of these roles. */
export async function notifyRoles(orgId: Types.ObjectId, roles: Role[], title: string, body?: string, link?: string, opts: NotifyOpts = {}) {
  const ms = await Membership.find({ orgId, role: { $in: roles as Role[] }, status: 'active' }, { userId: 1 }).lean();
  if (ms.length) await Notification.insertMany(ms.map((m) => ({ orgId, userId: m.userId, title, body, link })));
  if (opts.email) for (const m of ms) await emailUser(orgId, m.userId as Types.ObjectId, title, body, link, opts.kind);
}

import type { Types } from 'mongoose';
import type { AuthContext } from '../auth/session.js';
import { AuditLog, Membership, Notification, type Role } from '../models/core.js';

export async function audit(a: Pick<AuthContext, 'userId' | 'name'> & { orgId: Types.ObjectId | null }, action: string, target?: string, meta?: unknown) {
  await AuditLog.create({ orgId: a.orgId, actorUserId: a.userId, actorName: a.name, action, target, meta });
}

export async function systemAudit(orgId: Types.ObjectId, action: string, target?: string, meta?: unknown) {
  await AuditLog.create({ orgId, actorName: 'Automation', action, target, meta });
}

export async function notifyUser(orgId: Types.ObjectId, userId: Types.ObjectId | null | undefined, title: string, body?: string, link?: string) {
  if (!userId) return;
  await Notification.create({ orgId, userId, title, body, link });
}

/** Notify everyone in the organization holding one of these roles. */
export async function notifyRoles(orgId: Types.ObjectId, roles: Role[], title: string, body?: string, link?: string) {
  const ms = await Membership.find({ orgId, role: { $in: roles as Role[] }, status: 'active' }, { userId: 1 }).lean();
  if (ms.length) await Notification.insertMany(ms.map((m) => ({ orgId, userId: m.userId, title, body, link })));
}

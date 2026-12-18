import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import { config } from '../config.js';
import { forbidden, HttpError } from '../lib/http.js';
import { Membership, Organization, User, type Role } from '../models/core.js';
import { ROLE_PERMS, type Perm } from './permissions.js';

export const COOKIE = 'av_session';
const MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export interface AuthContext {
  userId: Types.ObjectId;
  name: string;
  email: string;
  isPlatformAdmin: boolean;
  orgId: Types.ObjectId | null;
  orgName: string | null;
  orgSlug: string | null;
  role: Role | null;
  personId: Types.ObjectId | null;
  perms: Set<Perm>;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function setSession(res: Response, userId: string, orgId: string | null) {
  const token = jwt.sign({ sub: userId, org: orgId }, config.jwtSecret, { expiresIn: '7d' });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, maxAge: MAX_AGE_MS, path: '/' });
}

export function clearSession(res: Response) {
  res.clearCookie(COOKIE, { path: '/' });
}

/** Loads the user and their membership in the active organization on every request, so role changes apply at once. */
export async function loadAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE];
  if (!token) return next();
  let payload: { sub: string; org: string | null };
  try {
    payload = jwt.verify(token, config.jwtSecret) as typeof payload;
  } catch {
    return next();
  }
  const user = await User.findById(payload.sub).lean();
  if (!user) return next();
  let membership = null;
  let org = null;
  if (payload.org) {
    membership = await Membership.findOne({ userId: user._id, orgId: payload.org, status: 'active' }).lean();
    if (membership) org = await Organization.findById(membership.orgId).lean();
    if (org?.status === 'suspended') {
      membership = null;
      org = null;
    }
  }
  const role = (membership?.role as Role | undefined) ?? null;
  req.auth = {
    userId: user._id,
    name: user.name,
    email: user.email,
    isPlatformAdmin: !!user.isPlatformAdmin,
    orgId: org?._id ?? null,
    orgName: org?.name ?? null,
    orgSlug: org?.slug ?? null,
    role,
    personId: (membership?.personId as Types.ObjectId | undefined) ?? null,
    perms: new Set(role ? ROLE_PERMS[role] : []),
  };
  next();
}

export function requireAuth(req: Request) {
  if (!req.auth) throw new HttpError(401, 'UNAUTHENTICATED', 'Please sign in');
  return req.auth;
}

/** Requires a signed-in user with an active organization. Returns the tenant-scoped context. */
export function requireOrg(req: Request) {
  const a = requireAuth(req);
  if (!a.orgId || !a.role) throw forbidden('No active organization');
  return a as AuthContext & { orgId: Types.ObjectId; role: Role };
}

export function can(a: AuthContext, perm: Perm) {
  return a.perms.has(perm);
}

export function requirePerm(req: Request, ...anyOf: Perm[]) {
  const a = requireOrg(req);
  if (!anyOf.some((p) => a.perms.has(p))) throw forbidden();
  return a;
}

export function requirePlatformAdmin(req: Request) {
  const a = requireAuth(req);
  if (!a.isPlatformAdmin) throw forbidden('Platform admins only');
  return a;
}

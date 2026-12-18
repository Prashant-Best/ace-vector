import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { ROLE_LABEL, portalFor } from '../auth/permissions.js';
import { clearSession, requireAuth, setSession } from '../auth/session.js';
import { config } from '../config.js';
import { HttpError, notFound, parse } from '../lib/http.js';
import { Membership, Organization, User, type Role } from '../models/core.js';
import { audit } from '../services/audit.js';

export const authRouter = Router();

// Simple in-memory limiter per IP+email: 8 failed tries in 15 minutes locks that pair for 15 minutes.
const fails = new Map<string, { n: number; until: number; first: number }>();
function checkLimit(key: string) {
  const f = fails.get(key);
  if (f && f.until > Date.now()) throw new HttpError(429, 'LOCKED', 'Too many attempts. Try again in a few minutes.');
}
function recordFail(key: string) {
  const now = Date.now();
  const f = fails.get(key);
  if (!f || now - f.first > 15 * 60_000) fails.set(key, { n: 1, until: 0, first: now });
  else if (++f.n >= 8) f.until = now + 15 * 60_000;
}

async function sessionPayload(userId: string, orgId: string | null) {
  const user = await User.findById(userId).lean();
  if (!user) throw notFound('User not found');
  const memberships = await Membership.find({ userId, status: 'active' }).lean();
  const orgs = await Organization.find({ _id: { $in: memberships.map((m) => m.orgId) } }).lean();
  const active = memberships.find((m) => String(m.orgId) === orgId) ?? null;
  const role = (active?.role as Role | undefined) ?? null;
  return {
    user: { id: String(user._id), name: user.name, email: user.email, isPlatformAdmin: !!user.isPlatformAdmin },
    activeOrgId: active ? String(active.orgId) : null,
    role,
    roleLabel: role ? ROLE_LABEL[role] : user.isPlatformAdmin ? 'Platform admin' : null,
    portal: portalFor(role, !!user.isPlatformAdmin),
    organizations: memberships.map((m) => {
      const o = orgs.find((x) => x._id.equals(m.orgId));
      return { id: String(m.orgId), name: o?.name, slug: o?.slug, role: m.role, roleLabel: ROLE_LABEL[m.role as Role] };
    }),
  };
}

authRouter.post('/login', async (req, res) => {
  const body = parse(z.object({ email: z.email(), password: z.string().min(1) }), req.body);
  const key = `${req.ip}|${body.email.toLowerCase()}`;
  checkLimit(key);
  const user = await User.findOne({ email: body.email.toLowerCase() });
  if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
    recordFail(key);
    throw new HttpError(401, 'BAD_LOGIN', 'Email or password is incorrect');
  }
  fails.delete(key);
  const memberships = await Membership.find({ userId: user._id, status: 'active' }).sort({ createdAt: 1 }).lean();
  // One organization: go straight in. Several: the client shows an organization picker.
  const orgId = memberships.length === 1 ? String(memberships[0].orgId) : null;
  user.lastLoginAt = new Date();
  await user.save();
  setSession(res, String(user._id), orgId);
  await audit({ userId: user._id, name: user.name, orgId: memberships[0]?.orgId ?? null }, 'auth.login');
  res.json(await sessionPayload(String(user._id), orgId));
});

authRouter.get('/me', async (req, res) => {
  if (!req.auth) return res.json({ user: null });
  res.json(await sessionPayload(String(req.auth.userId), req.auth.orgId ? String(req.auth.orgId) : null));
});

authRouter.post('/switch-org', async (req, res) => {
  const a = requireAuth(req);
  const { orgId } = parse(z.object({ orgId: z.string().nullable() }), req.body);
  if (orgId) {
    const m = await Membership.findOne({ userId: a.userId, orgId, status: 'active' }).lean();
    if (!m) throw notFound('You are not a member of that organization');
  }
  setSession(res, String(a.userId), orgId);
  res.json(await sessionPayload(String(a.userId), orgId));
});

authRouter.post('/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

/** Demo only: list the sample accounts so visitors can try each portal with one click. */
authRouter.get('/demo-accounts', async (_req, res) => {
  if (!config.demoMode) return res.json({ accounts: [] });
  const users = await User.find({ demo: true }).lean();
  const ms = await Membership.find({ userId: { $in: users.map((u) => u._id) } }).lean();
  const order = ['platform', 'company_admin', 'hr', 'it', 'manager', 'employee', 'new_joiner', 'candidate'];
  const accounts = users
    .map((u) => {
      const m = ms.find((x) => x.userId.equals(u._id));
      const role = u.isPlatformAdmin && !m ? 'platform' : (m?.role ?? 'none');
      return { email: u.email, name: u.name, role, roleLabel: role === 'platform' ? 'Platform admin' : ROLE_LABEL[role as Role] };
    })
    .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
  res.json({ accounts });
});

authRouter.post('/demo-login', async (req, res) => {
  if (!config.demoMode) throw notFound();
  const { email } = parse(z.object({ email: z.email() }), req.body);
  const user = await User.findOne({ email: email.toLowerCase(), demo: true });
  if (!user) throw notFound('Demo account not found');
  const m = await Membership.findOne({ userId: user._id, status: 'active' }).lean();
  setSession(res, String(user._id), m ? String(m.orgId) : null);
  res.json(await sessionPayload(String(user._id), m ? String(m.orgId) : null));
});

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}

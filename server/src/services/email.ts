/**
 * Email through Brevo (https://www.brevo.com), using its transactional email API.
 *
 * Settings (server environment, never the browser):
 *   BREVO_API_KEY        the API key from Brevo → SMTP & API → API keys
 *   EMAIL_FROM_ADDRESS   a sender verified in Brevo → Senders, domains & dedicated IPs
 *   EMAIL_FROM_NAME      optional, the name people see (default "Ace Vector")
 *   APP_URL              optional, the web app address used in links (default: first CLIENT_ORIGIN)
 *
 * Without a key, emails are still written to the log as "skipped", so everything else keeps working.
 * Addresses on reserved demo domains (.example, .test, .invalid, localhost) are never sent.
 */
import type { Types } from 'mongoose';
import { config } from '../config.js';
import { Organization, User } from '../models/core.js';
import { EmailLog } from '../models/email.js';

// BREVO_API_URL is only for tests against a stand-in server.
const BREVO_URL = process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email';
const MAX_ATTEMPTS = 4;

export const emailConfigured = () => Boolean(config.brevoKey && config.emailFrom);

export function emailStatus() {
  return {
    provider: 'Brevo',
    configured: emailConfigured(),
    hasKey: Boolean(config.brevoKey),
    from: config.emailFrom ? `${config.emailFromName} <${config.emailFrom}>` : null,
    appUrl: config.appUrl,
  };
}

const DEMO_DOMAIN = /@([^@]+\.)?(example|test|invalid|localhost)$|@example\.(com|org|net)$/i;
export const isDemoAddress = (email: string) => DEMO_DOMAIN.test(email.trim());

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const appLink = (path = '/') => config.appUrl.replace(/\/$/, '') + (path.startsWith('/') ? path : '/' + path);

/** A simple, readable HTML email that works in Gmail, Outlook and phones. */
export function layout(o: { orgName: string; heading: string; paragraphs: string[]; button?: { label: string; href: string }; footnote?: string }) {
  const p = o.paragraphs.map((t) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#33393e">${t}</p>`).join('');
  const btn = o.button
    ? `<p style="margin:22px 0 6px"><a href="${esc(o.button.href)}" style="display:inline-block;background:#10b981;color:#03251a;text-decoration:none;font-weight:600;font-size:15px;padding:11px 20px;border-radius:8px">${esc(o.button.label)}</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#f6f7f8;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f7f8;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e4e7ea;border-radius:12px">
<tr><td style="padding:22px 28px 0;font-size:13px;font-weight:600;color:#14181b">${esc(o.orgName)}</td></tr>
<tr><td style="padding:14px 28px 26px">
<h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#14181b">${esc(o.heading)}</h1>
${p}${btn}
</td></tr></table>
<p style="max-width:560px;margin:14px auto 0;font-size:12px;line-height:1.5;color:#7a8288">${o.footnote ? esc(o.footnote) + '<br>' : ''}Sent by ${esc(o.orgName)} through Ace Vector. Please don't reply to this email; use the link above instead.</p>
</td></tr></table></body></html>`;
}

const toText = (html: string) =>
  html
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, '$2: $1')
    .replace(/<(br|\/p|\/h1|\/tr)[^>]*>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();

interface QueueInput {
  orgId?: Types.ObjectId | null;
  to: string;
  toName?: string;
  subject: string;
  html: string;
  kind?: string;
  attachments?: { name: string; content: string }[];
}

/** Puts an email in the outbox. Returns at once; the worker sends it. */
export async function queueEmail(e: QueueInput) {
  const to = e.to.trim().toLowerCase();
  const base = { orgId: e.orgId ?? undefined, to, toName: e.toName, subject: e.subject, kind: e.kind ?? 'notification', html: e.html, text: toText(e.html) };
  if (isDemoAddress(to)) return EmailLog.create({ ...base, status: 'skipped', reason: 'Demo address, not a real inbox' });
  if (!emailConfigured()) return EmailLog.create({ ...base, status: 'skipped', reason: config.brevoKey ? 'No sender address set (EMAIL_FROM_ADDRESS)' : 'Email is not set up yet (no Brevo key)' });
  return EmailLog.create({ ...base, attachments: e.attachments, status: 'queued' });
}

const orgNames = new Map<string, string>();
export async function orgName(orgId?: Types.ObjectId | null) {
  if (!orgId) return 'Ace Vector';
  const k = String(orgId);
  if (!orgNames.has(k)) orgNames.set(k, (await Organization.findById(orgId, { name: 1 }).lean())?.name ?? 'Ace Vector');
  return orgNames.get(k)!;
}

/** Emails one user a notification: the same title and text they see in the app, with a button to open it. */
export async function emailUser(orgId: Types.ObjectId, userId: Types.ObjectId, title: string, body?: string, link?: string, kind = 'notification') {
  const u = await User.findById(userId, { email: 1, name: 1 }).lean();
  if (!u) return;
  const name = await orgName(orgId);
  const html = layout({
    orgName: name,
    heading: title,
    paragraphs: [`Hi ${esc(u.name.split(' ')[0])},`, ...(body ? [esc(body)] : [])],
    button: link ? { label: 'Open in Ace Vector', href: appLink(link) } : undefined,
  });
  await queueEmail({ orgId, to: u.email, toName: u.name, subject: title, html, kind });
}

async function sendOne(id: Types.ObjectId) {
  const e = await EmailLog.findOneAndUpdate({ _id: id, status: 'queued' }, { status: 'sending', $inc: { attempts: 1 } }, { new: true });
  if (!e) return;
  try {
    const res = await fetch(BREVO_URL, {
      method: 'POST',
      headers: { 'api-key': config.brevoKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: config.emailFromName, email: config.emailFrom },
        to: [{ email: e.to, ...(e.toName ? { name: e.toName } : {}) }],
        subject: e.subject,
        htmlContent: e.html,
        textContent: e.text || undefined,
        tags: [e.kind],
        ...(e.attachments?.length ? { attachment: e.attachments.map((a) => ({ name: a.name, content: a.content })) } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json().catch(() => ({}))) as { messageId?: string; message?: string; code?: string };
    if (res.ok) {
      await EmailLog.updateOne({ _id: e._id }, { status: 'sent', sentAt: new Date(), providerId: data.messageId, $unset: { attachments: 1, reason: 1 } });
      return;
    }
    // 429 (daily limit or too fast) and 5xx are worth retrying; other errors (bad key, unverified sender) are not.
    const retry = (res.status === 429 || res.status >= 500) && e.attempts < MAX_ATTEMPTS;
    const reason = `Brevo ${res.status}: ${data.message ?? data.code ?? 'error'}`;
    await EmailLog.updateOne({ _id: e._id }, retry ? { status: 'queued', reason, nextAttemptAt: new Date(Date.now() + 60_000 * 2 ** e.attempts) } : { status: 'failed', reason });
  } catch (err) {
    const retry = e.attempts < MAX_ATTEMPTS;
    const reason = `Could not reach Brevo: ${(err as Error).message}`;
    await EmailLog.updateOne({ _id: e._id }, retry ? { status: 'queued', reason, nextAttemptAt: new Date(Date.now() + 60_000 * 2 ** e.attempts) } : { status: 'failed', reason });
  }
}

/** Sends queued emails, four at a time, every two seconds. */
export function startEmailWorker() {
  let busy = false;
  // Emails left "sending" by a restart go back in the queue.
  EmailLog.updateMany({ status: 'sending' }, { status: 'queued' }).catch(() => {});
  const tick = async () => {
    if (busy || !emailConfigured()) return;
    busy = true;
    try {
      for (;;) {
        const batch = await EmailLog.find({ status: 'queued', nextAttemptAt: { $lte: new Date() } }, { _id: 1 }).sort({ createdAt: 1 }).limit(4).lean();
        if (!batch.length) break;
        await Promise.all(batch.map((b) => sendOne(b._id)));
      }
    } finally {
      busy = false;
    }
  };
  const t = setInterval(() => tick().catch((e) => console.error('email worker', e)), 2000);
  return () => clearInterval(t);
}

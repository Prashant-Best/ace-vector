import { Schema, model } from 'mongoose';

const id = Schema.Types.ObjectId;

/**
 * Every email the app sends. It is also the outbox: a row starts as "queued" and the email
 * worker sends it through Brevo, so a slow email never holds up a page.
 */
const emailSchema = new Schema(
  {
    orgId: { type: id, index: true },
    to: { type: String, required: true },
    toName: String,
    subject: { type: String, required: true },
    /** What kind of email this is, for the log and Brevo tags: offer_letter, payslip, leave, ticket, test… */
    kind: { type: String, default: 'notification' },
    html: String,
    text: String,
    attachments: [{ name: String, content: String, _id: false }], // base64; removed once sent
    status: { type: String, enum: ['queued', 'sending', 'sent', 'failed', 'skipped'], default: 'queued', index: true },
    /** Why it was skipped or failed, in plain words. */
    reason: String,
    attempts: { type: Number, default: 0 },
    nextAttemptAt: { type: Date, default: () => new Date() },
    providerId: String,
    sentAt: Date,
  },
  { timestamps: true },
);
emailSchema.index({ orgId: 1, createdAt: -1 });
emailSchema.index({ status: 1, nextAttemptAt: 1 });
// Keep the log for 180 days.
emailSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 });
export const EmailLog = model('EmailLog', emailSchema);

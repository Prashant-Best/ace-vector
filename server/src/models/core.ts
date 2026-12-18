import { Schema, model, Types, type InferSchemaType } from 'mongoose';

const id = Schema.Types.ObjectId;

/** A company (tenant). Every business record carries its orgId. */
const organizationSchema = new Schema(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    plan: { type: String, enum: ['trial', 'starter', 'growth', 'enterprise', 'internal'], default: 'trial' },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    pricePerEmployeeInr: { type: Number, default: 120 },
    settings: {
      timezone: { type: String, default: 'Asia/Kolkata' },
      workStart: { type: String, default: '09:30' },
      graceMinutes: { type: Number, default: 15 },
      halfDayHours: { type: Number, default: 4 },
      aiMonthlyQuestionsPerPerson: { type: Number, default: 40 },
    },
  },
  { timestamps: true },
);
export const Organization = model('Organization', organizationSchema);
export type OrganizationDoc = InferSchemaType<typeof organizationSchema> & { _id: Types.ObjectId };

/** A login identity. One person can belong to several organizations. */
const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true },
    passwordHash: { type: String, required: true },
    isPlatformAdmin: { type: Boolean, default: false },
    demo: { type: Boolean, default: false },
    lastLoginAt: Date,
  },
  { timestamps: true },
);
export const User = model('User', userSchema);

export const ROLES = ['company_admin', 'hr', 'it', 'manager', 'employee', 'new_joiner', 'candidate'] as const;
export type Role = (typeof ROLES)[number];

/** The link between a user and an organization, with the role they hold there. */
const membershipSchema = new Schema(
  {
    orgId: { type: id, ref: 'Organization', required: true, index: true },
    userId: { type: id, ref: 'User', required: true, index: true },
    role: { type: String, enum: ROLES, required: true },
    personId: { type: id, ref: 'Person' },
    status: { type: String, enum: ['active', 'removed'], default: 'active' },
  },
  { timestamps: true },
);
membershipSchema.index({ orgId: 1, userId: 1 }, { unique: true });
export const Membership = model('Membership', membershipSchema);

const departmentSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    name: { type: String, required: true },
    headPersonId: { type: id, ref: 'Person' },
  },
  { timestamps: true },
);
departmentSchema.index({ orgId: 1, name: 1 }, { unique: true });
export const Department = model('Department', departmentSchema);

/** Who did what, when. Write-once. */
const auditSchema = new Schema({
  orgId: { type: id, index: true },
  actorUserId: { type: id, ref: 'User' },
  actorName: String,
  action: { type: String, required: true },
  target: String,
  meta: Schema.Types.Mixed,
  at: { type: Date, default: Date.now, index: true },
});
export const AuditLog = model('AuditLog', auditSchema);

const notificationSchema = new Schema({
  orgId: { type: id, required: true, index: true },
  userId: { type: id, required: true, index: true },
  title: { type: String, required: true },
  body: String,
  link: String,
  readAt: Date,
  createdAt: { type: Date, default: Date.now },
});
export const Notification = model('Notification', notificationSchema);

/** Outbox of domain events. The automation worker picks these up. */
const eventSchema = new Schema({
  orgId: { type: id, required: true, index: true },
  type: { type: String, required: true },
  payload: Schema.Types.Mixed,
  status: { type: String, enum: ['pending', 'processing', 'done', 'failed'], default: 'pending', index: true },
  attempts: { type: Number, default: 0 },
  error: String,
  createdAt: { type: Date, default: Date.now },
  processedAt: Date,
});
export const DomainEvent = model('DomainEvent', eventSchema);

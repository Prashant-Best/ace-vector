import { Schema, model, type Types } from 'mongoose';

const id = Schema.Types.ObjectId;

export const ASSET_TYPES = ['laptop', 'monitor', 'phone', 'headset', 'access_card', 'other'] as const;
export const ASSET_STATUS = ['in_stock', 'reserved', 'assigned', 'repair', 'retired'] as const;

/** A company-owned item: who has it now, who it is kept for, and everything that happened to it. */
const assetSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    tag: { type: String, required: true },
    type: { type: String, enum: ASSET_TYPES, required: true },
    name: { type: String, required: true },
    serial: String,
    status: { type: String, enum: ASSET_STATUS, default: 'in_stock', index: true },
    assignedTo: { type: id, ref: 'Person', index: true },
    reservedFor: { type: id, ref: 'Person', index: true },
    purchaseDate: String,
    costInr: Number,
    warrantyUntil: String,
    history: [{ action: String, at: { type: Date, default: Date.now }, byName: String, note: String, _id: false }],
  },
  { timestamps: true },
);
assetSchema.index({ orgId: 1, tag: 1 }, { unique: true });
export const Asset = model('Asset', assetSchema);

export const TICKET_CATEGORIES = ['it', 'hr', 'payroll', 'facilities'] as const;
export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export const TICKET_STATUS = ['open', 'in_progress', 'waiting', 'resolved', 'closed'] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

/** Which team answers each category. IT also handles facilities; HR also handles payroll. */
export const TEAM_FOR: Record<TicketCategory, 'it' | 'hr'> = { it: 'it', facilities: 'it', hr: 'hr', payroll: 'hr' };

/** A helpdesk request from an employee or joiner, with its replies and response-time target. */
const ticketSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    number: { type: Number, required: true },
    requesterPersonId: { type: id, ref: 'Person', required: true, index: true },
    requesterUserId: { type: id, required: true },
    category: { type: String, enum: TICKET_CATEGORIES, required: true },
    team: { type: String, enum: ['it', 'hr'], required: true, index: true },
    subject: { type: String, required: true },
    description: String,
    priority: { type: String, enum: TICKET_PRIORITIES, default: 'normal' },
    status: { type: String, enum: TICKET_STATUS, default: 'open', index: true },
    assigneeUserId: id,
    assigneeName: String,
    assetId: { type: id, ref: 'Asset' },
    dueAt: Date,
    breached: { type: Boolean, default: false },
    firstResponseAt: Date,
    resolvedAt: Date,
    source: { type: String, enum: ['person', 'automation'], default: 'person' },
    comments: [
      {
        byName: String,
        byUserId: id,
        text: String,
        internal: { type: Boolean, default: false },
        kind: { type: String, enum: ['reply', 'note', 'system', 'suggestion'], default: 'reply' },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true },
);
ticketSchema.index({ orgId: 1, number: 1 }, { unique: true });
export const Ticket = model('Ticket', ticketSchema);

/** Next ticket number for a company (TKT-1001, 1002, ...). */
export async function nextTicketNumber(orgId: Types.ObjectId) {
  const last = await Ticket.findOne({ orgId }, { number: 1 }).sort({ number: -1 }).lean();
  return (last?.number ?? 1000) + 1;
}

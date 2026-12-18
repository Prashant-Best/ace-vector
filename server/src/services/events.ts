import type { Types } from 'mongoose';
import { DomainEvent } from '../models/core.js';

export type EventType =
  | 'application.created'
  | 'application.stage_changed'
  | 'offer.sent'
  | 'offer.accepted'
  | 'joining.completed'
  | 'leave.requested'
  | 'leave.approved'
  | 'leave.rejected'
  | 'ticket.created'
  | 'ticket.resolved';

/** Writes the event to the outbox. The automation worker processes it within a couple of seconds. */
export async function emit(orgId: Types.ObjectId, type: EventType, payload: Record<string, unknown>) {
  await DomainEvent.create({ orgId, type, payload });
}

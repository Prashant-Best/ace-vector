import type { Types } from 'mongoose';
import { Person } from '../models/people.js';

/** Everyone who reports to this person, directly or indirectly. */
export async function reportIds(orgId: Types.ObjectId, managerPersonId: Types.ObjectId | null) {
  if (!managerPersonId) return [] as Types.ObjectId[];
  const out: Types.ObjectId[] = [];
  let frontier = [managerPersonId];
  for (let depth = 0; depth < 10 && frontier.length; depth++) {
    const next = await Person.find({ orgId, managerId: { $in: frontier }, status: { $in: ['employee', 'joiner'] } }, { _id: 1 }).lean();
    frontier = next.map((p) => p._id);
    out.push(...frontier);
  }
  return out;
}

export async function isInTeam(orgId: Types.ObjectId, managerPersonId: Types.ObjectId | null, personId: Types.ObjectId) {
  return (await reportIds(orgId, managerPersonId)).some((id) => id.equals(personId));
}

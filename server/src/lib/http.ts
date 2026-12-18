import type { NextFunction, Request, Response } from 'express';
import { z, ZodError } from 'zod';

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export const notFound = (what = 'Not found') => new HttpError(404, 'NOT_FOUND', what);
export const forbidden = (what = 'You do not have access to this') => new HttpError(403, 'FORBIDDEN', what);
export const badRequest = (what: string) => new HttpError(400, 'BAD_REQUEST', what);

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  return schema.parse(data);
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'VALIDATION', message: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
  }
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.code, message: err.message });
  const e = err as { name?: string; code?: number; message?: string; type?: string; status?: number };
  if (e?.type === 'entity.too.large') return res.status(413).json({ error: 'TOO_LARGE', message: 'The file is too large. The limit is 2 MB.' });
  if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: 'BAD_JSON', message: 'The request could not be read' });
  if (e?.name === 'CastError') return res.status(400).json({ error: 'BAD_ID', message: 'Invalid id' });
  if (e?.code === 11000) return res.status(409).json({ error: 'DUPLICATE', message: 'This already exists' });
  console.error(err);
  res.status(500).json({ error: 'SERVER', message: 'Something went wrong' });
}

/** Today's date as YYYY-MM-DD in a time zone. */
export function dayKey(d = new Date(), tz = 'Asia/Kolkata') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function addDays(day: string, n: number) {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isWeekend(day: string) {
  const w = new Date(day + 'T00:00:00Z').getUTCDay();
  return w === 0 || w === 6;
}

export function workingDaysBetween(from: string, to: string) {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (!isWeekend(d)) out.push(d);
  return out;
}

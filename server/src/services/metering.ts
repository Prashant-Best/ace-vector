import type { NextFunction, Request, Response } from 'express';
import { dayKey } from '../lib/http.js';
import { UsageDaily } from '../models/ops.js';

type Counters = Partial<Record<'requests' | 'serverMs' | 'responseBytes' | 'emails' | 'aiQuestions' | 'aiCacheHits' | 'aiInputTokens' | 'aiOutputTokens' | 'aiCostUsd' | 'aiEstimatedCostUsd' | 'resumesScored', number>>;

// orgId|day -> counters. Kept in memory and flushed in batches, so metering adds no database write per request.
const buffer = new Map<string, Counters>();

export function meter(orgId: string | null | undefined, add: Counters) {
  const key = `${orgId ?? 'platform'}|${dayKey()}`;
  const cur = buffer.get(key) ?? {};
  for (const [k, v] of Object.entries(add)) cur[k as keyof Counters] = (cur[k as keyof Counters] ?? 0) + (v ?? 0);
  buffer.set(key, cur);
}

/** Express middleware: counts every request and its server time against the caller's company. */
export function meteringMiddleware(req: Request, res: Response, next: NextFunction) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const bytes = Number(res.getHeader('content-length') ?? 0);
    meter(req.auth?.orgId?.toString(), { requests: 1, serverMs: ms, responseBytes: bytes });
  });
  next();
}

export async function flushUsage() {
  if (!buffer.size) return;
  const entries = [...buffer.entries()];
  buffer.clear();
  await UsageDaily.bulkWrite(
    entries.map(([key, inc]) => {
      const [org, day] = key.split('|');
      return {
        updateOne: {
          filter: { orgId: org === 'platform' ? null : org, day },
          update: { $inc: inc },
          upsert: true,
        },
      };
    }),
  );
}

export function startMeteringFlush(intervalMs = 5000) {
  return setInterval(() => flushUsage().catch((e) => console.error('usage flush', e)), intervalMs);
}

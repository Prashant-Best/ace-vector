/**
 * Turns one application (job + resume text) into numbers a small model can learn from.
 * Everything here is read with the same free resume reader the rules scorer uses: no AI service.
 */
import { parseResume, type JobLike } from '../services/scoring.js';

export const FEATURE_NAMES = [
  'Must-have skills found (share)',
  'Nice-to-have skills found (share)',
  'Experience vs required (ratio, max 2)',
  'Below required experience',
  'Notice period (days / 90)',
  'Notice over 60 days',
  'Degree mentioned',
  'Other relevant skills (count / 10)',
  'No experience stated',
] as const;

export function features(job: JobLike, resumeText: string): number[] {
  const p = parseResume(resumeText);
  const has = (s: string) => p.skills.some((x) => x.toLowerCase() === s.toLowerCase());
  const must = job.mustHave ?? [];
  const nice = job.niceToHave ?? [];
  const minYears = job.minYears ?? 0;
  const mustShare = must.length ? must.filter(has).length / must.length : 1;
  const niceShare = nice.length ? nice.filter(has).length / nice.length : 1;
  const yearsRatio = minYears > 0 ? Math.min(p.years / minYears, 2) : 1;
  const notice = p.noticeDays ?? 45; // unknown: assume a typical notice period
  const extra = p.skills.filter((s) => !must.includes(s) && !nice.includes(s)).length;
  return [mustShare, niceShare, yearsRatio, p.years < minYears ? 1 : 0, notice / 90, notice > 60 ? 1 : 0, p.education ? 1 : 0, Math.min(extra, 10) / 10, p.years === 0 ? 1 : 0];
}

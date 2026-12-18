/**
 * Rule-based resume reading and ranking. Free to run, explainable, and a person always makes the decision.
 * A Claude-based scorer can replace `scoreApplication` later without touching the ATS screens.
 */

export const SKILL_CATALOG = [
  'JavaScript', 'TypeScript', 'React', 'Next.js', 'Node.js', 'Express', 'MongoDB', 'PostgreSQL', 'MySQL', 'Redis',
  'Python', 'Django', 'FastAPI', 'Java', 'Spring Boot', 'Go', 'C#', '.NET', 'PHP', 'Laravel',
  'AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes', 'Terraform', 'CI/CD', 'Jenkins', 'GitHub Actions', 'Linux',
  'HTML', 'CSS', 'Tailwind', 'Figma', 'UI Design', 'UX Research', 'Testing', 'Jest', 'Playwright', 'Selenium',
  'Machine Learning', 'Data Analysis', 'SQL', 'Power BI', 'Excel', 'Tableau', 'Pandas', 'Spark',
  'Recruitment', 'Onboarding', 'Payroll', 'Employee Relations', 'HRMS', 'Labour Law', 'Communication',
  'Sales', 'CRM', 'Salesforce', 'Lead Generation', 'Negotiation', 'Customer Support', 'Zendesk',
  'Accounting', 'Tally', 'GST', 'Financial Analysis', 'Project Management', 'Agile', 'Scrum', 'Jira', 'Leadership',
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

function skillRegex(skill: string) {
  return new RegExp(`(^|[^a-z0-9])${escape(skill.toLowerCase())}($|[^a-z0-9])`, 'i');
}

export interface Parsed {
  skills: string[];
  years: number;
  noticeDays: number | null;
  education: string | null;
}

export function parseResume(text: string): Parsed {
  const t = text ?? '';
  const skills = SKILL_CATALOG.filter((s) => skillRegex(s).test(t));
  let years = 0;
  for (const m of t.matchAll(/(\d{1,2})(?:\.\d)?\s*\+?\s*(?:years|yrs|year)/gi)) years = Math.max(years, Number(m[1]));
  let noticeDays: number | null = null;
  const n = t.match(/notice[^0-9]{0,25}(\d{1,3})\s*(day|days|month|months)/i);
  if (n) noticeDays = /month/i.test(n[2]) ? Number(n[1]) * 30 : Number(n[1]);
  if (/immediate(ly)? (joiner|available)|serving notice.*(over|done)/i.test(t)) noticeDays = 0;
  const edu = t.match(/\b(B\.?Tech|M\.?Tech|B\.?E\.?|MCA|BCA|MBA|B\.?Sc|M\.?Sc|B\.?Com|PhD)\b/i);
  return { skills, years, noticeDays, education: edu ? edu[1] : null };
}

function evidenceFor(text: string, skill: string) {
  const re = skillRegex(skill);
  const sentence = text.split(/(?<=[.!?])\s+|\n+/).find((s) => re.test(s));
  if (!sentence) return '';
  const s = sentence.trim();
  return s.length > 160 ? s.slice(0, 157) + '...' : s;
}

export interface JobLike {
  mustHave?: string[] | null;
  niceToHave?: string[] | null;
  minYears?: number | null;
}

export function scoreApplication(job: JobLike, resumeText: string) {
  const parsed = parseResume(resumeText);
  const must = job.mustHave ?? [];
  const nice = job.niceToHave ?? [];
  const minYears = job.minYears ?? 0;
  const breakdown: { criterion: string; points: number; max: number; evidence: string }[] = [];

  const mustMax = must.length ? 60 / must.length : 0;
  for (const s of must) {
    const ev = evidenceFor(resumeText, s);
    breakdown.push({ criterion: `Must have: ${s}`, points: ev ? round(mustMax) : 0, max: round(mustMax), evidence: ev || 'Not found in resume' });
  }
  const niceMax = nice.length ? 20 / nice.length : 0;
  for (const s of nice) {
    const ev = evidenceFor(resumeText, s);
    breakdown.push({ criterion: `Nice to have: ${s}`, points: ev ? round(niceMax) : 0, max: round(niceMax), evidence: ev || 'Not found in resume' });
  }
  const expPoints = minYears > 0 ? Math.min(parsed.years / minYears, 1) * 20 : 20;
  breakdown.push({
    criterion: `Experience (${minYears}+ years)`,
    points: round(expPoints),
    max: 20,
    evidence: parsed.years ? `${parsed.years} years mentioned` : 'No years of experience found',
  });

  const maxTotal = breakdown.reduce((a, b) => a + b.max, 0) || 1;
  const total = Math.round((breakdown.reduce((a, b) => a + b.points, 0) / maxTotal) * 100);
  const passedFilters = must.every((s) => skillRegex(s).test(resumeText)) && parsed.years >= minYears;
  return { parsed, score: { total, scorer: 'rules-v1', passedFilters, breakdown } };
}

const round = (n: number) => Math.round(n * 10) / 10;

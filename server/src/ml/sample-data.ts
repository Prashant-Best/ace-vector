/**
 * Makes a balanced, made-up set of past hiring decisions to try the trainer on.
 * Each row is a job, a resume written as plain text, and what "HR" decided (shortlisted or rejected).
 * The decision comes from a hidden rule with some randomness, like real people: it weighs must-have
 * skills most, then experience, and dislikes notice periods over 60 days (which the rules scorer ignores).
 *
 * Run: npx tsx src/ml/sample-data.ts [rows]   (default 2000; always half shortlisted, half rejected)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Job { title: string; mustHave: string[]; niceToHave: string[]; minYears: number }
export interface Row { job: Job; name: string; resumeText: string; label: 0 | 1 }

export const JOBS: Job[] = [
  { title: 'Senior React Developer', mustHave: ['React', 'TypeScript', 'Node.js'], niceToHave: ['AWS', 'Testing', 'MongoDB'], minYears: 4 },
  { title: 'DevOps Engineer', mustHave: ['Docker', 'Kubernetes', 'AWS'], niceToHave: ['Terraform', 'CI/CD', 'Linux'], minYears: 3 },
  { title: 'HR Executive', mustHave: ['Recruitment', 'Onboarding'], niceToHave: ['Payroll', 'Excel', 'HRMS'], minYears: 2 },
  { title: 'Regional Sales Manager', mustHave: ['Sales', 'CRM', 'Negotiation'], niceToHave: ['Salesforce', 'Lead Generation', 'Leadership'], minYears: 5 },
  { title: 'Data Analyst', mustHave: ['SQL', 'Excel', 'Power BI'], niceToHave: ['Python', 'Tableau', 'Pandas'], minYears: 2 },
  { title: 'Backend Developer (Java)', mustHave: ['Java', 'Spring Boot', 'MySQL'], niceToHave: ['Docker', 'Redis', 'AWS'], minYears: 3 },
  { title: 'Accountant', mustHave: ['Accounting', 'Tally', 'GST'], niceToHave: ['Excel', 'Financial Analysis'], minYears: 2 },
  { title: 'Customer Support Lead', mustHave: ['Customer Support', 'Communication'], niceToHave: ['Zendesk', 'CRM', 'Leadership'], minYears: 3 },
];

const OTHER = ['Communication', 'Excel', 'Agile', 'Jira', 'Leadership', 'SQL', 'Python', 'Java', 'Scrum', 'Linux', 'HTML', 'CSS', 'Project Management', 'Figma'];
const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Ishaan', 'Kabir', 'Rohan', 'Arjun', 'Karan', 'Ananya', 'Diya', 'Priya', 'Sneha', 'Meera', 'Riya', 'Kavya', 'Neha', 'Pooja', 'Simran', 'Nikhil', 'Rahul'];
const LAST = ['Sharma', 'Verma', 'Iyer', 'Reddy', 'Nair', 'Gupta', 'Patel', 'Das', 'Kapoor', 'Mehta', 'Rao', 'Singh', 'Joshi', 'Pillai', 'Kulkarni'];
const DEGREES = ['B.Tech', 'B.E.', 'MCA', 'BCA', 'MBA', 'B.Com', 'B.Sc'];

/** Small seeded random number generator, so the same command always makes the same data. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRows(total: number, seed = 42, jobs: Job[] = JOBS): Row[] {
  const r = rng(seed);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const normal = () => Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r());
  const perClass = Math.floor(total / 2 / jobs.length); // per job and per decision, so every role is 50/50
  const pos: Row[] = [];
  const neg: Row[] = [];

  for (const job of jobs) {
    let p = 0;
    let n = 0;
    while (p < perClass || n < perClass) {
      const q = r(); // how strong this candidate really is
      const must = job.mustHave.filter(() => r() < 0.3 + 0.65 * q);
      const nice = job.niceToHave.filter(() => r() < 0.15 + 0.6 * q);
      const other = OTHER.filter(() => r() < 0.15);
      const years = Math.max(0, Math.min(20, Math.round(job.minYears * (0.3 + 1.5 * q) + normal())));
      const notice = pick([0, 15, 30, 30, 45, 60, 60, 90, 90]);
      const degree = r() < 0.75 ? pick(DEGREES) : null;
      const statesYears = r() < 0.92; // some resumes never say how many years

      // Hidden HR taste, with noise: what a real team might weigh.
      const mustShare = job.mustHave.length ? must.length / job.mustHave.length : 1;
      const niceShare = job.niceToHave.length ? nice.length / job.niceToHave.length : 1;
      const expRatio = Math.min(years / job.minYears, 1.5);
      const utility = 3.2 * mustShare + 1.0 * niceShare + 1.6 * expRatio - 1.3 * (notice > 60 ? 1 : 0) + 0.3 * (degree ? 1 : 0) + 0.55 * normal();
      const label: 0 | 1 = utility > 4.3 ? 1 : 0;
      if ((label ? p : n) >= perClass) continue;
      if (label) p++;
      else n++;

      const name = `${pick(FIRST)} ${pick(LAST)}`;
      const skills = [...must, ...nice, ...other].sort(() => r() - 0.5);
      const lines = [
        name,
        statesYears ? `${job.title.replace(/^Senior /, '')} with ${years}${r() < 0.3 ? '+' : ''} ${r() < 0.2 ? 'yrs' : 'years'} of experience.` : `${job.title.replace(/^Senior /, '')}.`,
        skills.length ? `Skills: ${skills.join(', ')}.` : 'Skills: on request.',
        skills.length > 1 ? `Recent work: delivered projects using ${skills.slice(0, 2).join(' and ')} for a mid-size company.` : 'Recent work: general operations.',
        degree ? `Education: ${degree}.` : '',
        notice === 0 ? 'Immediate joiner.' : `Notice period: ${notice >= 60 && r() < 0.5 ? `${notice / 30} months` : `${notice} days`}.`,
      ].filter(Boolean);
      (label ? pos : neg).push({ job, name, resumeText: lines.join('\n'), label });
    }
  }
  const rows = [...pos, ...neg];
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return rows;
}

export const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'ml-output');

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const total = Number(process.argv[2] ?? 2000);
  const rows = makeRows(total);
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, 'sample-applications.jsonl'), rows.map((x) => JSON.stringify(x)).join('\n'));
  const csv = (s: string) => `"${s.replace(/"/g, '""')}"`;
  writeFileSync(
    join(OUT_DIR, 'sample-applications.csv'),
    '﻿' + ['Job,Candidate,HR decision,Resume', ...rows.map((x) => [x.job.title, x.name, x.label ? 'Shortlisted' : 'Rejected', x.resumeText].map(csv).join(','))].join('\r\n'),
  );
  const byJob = new Map<string, [number, number]>();
  for (const x of rows) {
    const c = byJob.get(x.job.title) ?? [0, 0];
    c[x.label] += 1;
    byJob.set(x.job.title, c);
  }
  console.log(`Made ${rows.length} rows: ${rows.filter((x) => x.label).length} shortlisted, ${rows.filter((x) => !x.label).length} rejected`);
  for (const [t, [n, p]] of byJob) console.log(`  ${t.padEnd(28)} shortlisted ${String(p).padStart(4)}  rejected ${String(n).padStart(4)}`);
  console.log(`Saved to ${OUT_DIR}`);
}

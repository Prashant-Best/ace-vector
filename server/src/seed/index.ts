/**
 * Demo data: one 300-person company (your own, "internal"), two small SaaS customers, demo logins for every role,
 * jobs with scored candidates, a new joiner mid-onboarding, leave, attendance, policies and 45 days of usage history.
 * WARNING: drops the configured database first.
 */
import bcrypt from 'bcryptjs';
import mongoose, { Types } from 'mongoose';
import { config, mongoOptions } from '../config.js';
import { addDays, dayKey, isWeekend } from '../lib/http.js';
import { Department, Membership, Notification, Organization, User, type Role } from '../models/core.js';
import { Application, DEFAULT_STAGES, Job, JoiningPlan } from '../models/hiring.js';
import { AutomationRun, Bill, PolicyDoc, UsageDaily } from '../models/ops.js';
import { Asset, TEAM_FOR, Ticket } from '../models/service.js';
import { Attendance, LeaveBalance, LeaveRequest, LeaveType, Person } from '../models/people.js';
import { joiningTasks, TEMPLATES } from '../services/automation.js';
import { getSettings } from '../services/costs.js';
import { scoreApplication } from '../services/scoring.js';
import { mlScore, trainCompanyModel } from '../services/shortlist.js';
import { JOBS as SAMPLE_JOBS, makeRows } from '../ml/sample-data.js';
import { POLICIES } from './policies.js';
import { PayrollRun, Payslip, Salary } from '../models/payroll.js';
import { buildRun, currentMonth, ptStateFor } from '../services/payroll.js';

// Deterministic randomness so every reseed looks the same.
let seed = 20261218;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
const sample = <T>(a: T[], n: number) => [...a].sort(() => rnd() - 0.5).slice(0, n);

const FIRST = ['Aarav', 'Vivaan', 'Aditya', 'Vihaan', 'Arjun', 'Sai', 'Reyansh', 'Ayaan', 'Krishna', 'Ishaan', 'Rohan', 'Kunal', 'Siddharth', 'Rahul', 'Karan', 'Nikhil', 'Varun', 'Manish', 'Amit', 'Deepak', 'Ananya', 'Diya', 'Aadhya', 'Saanvi', 'Pari', 'Anika', 'Navya', 'Myra', 'Sara', 'Isha', 'Priya', 'Neha', 'Pooja', 'Kavya', 'Meera', 'Riya', 'Tanvi', 'Sneha', 'Shreya', 'Nisha', 'Farhan', 'Imran', 'Zoya', 'Ayesha', 'Harpreet', 'Gurpreet', 'Jaspreet', 'Joseph', 'Maria', 'Thomas'];
const LAST = ['Sharma', 'Verma', 'Gupta', 'Iyer', 'Nair', 'Reddy', 'Rao', 'Patel', 'Shah', 'Mehta', 'Kapoor', 'Singh', 'Chopra', 'Malhotra', 'Bose', 'Das', 'Banerjee', 'Mukherjee', 'Kulkarni', 'Joshi', 'Desai', 'Pillai', 'Menon', 'Khan', 'Ahmed', 'Fernandes', "D'Souza", 'Gill', 'Sandhu', 'Agarwal'];
const CITIES = ['Bengaluru', 'Pune', 'Gurugram', 'Hyderabad', 'Mumbai', 'Chennai', 'Noida'];

const DEPTS: { name: string; size: number; managers: number; titles: string[]; head: string; mgrTitle: string }[] = [
  { name: 'Engineering', size: 128, managers: 7, titles: ['Software Engineer', 'Senior Software Engineer', 'QA Engineer', 'Frontend Developer', 'Backend Developer', 'DevOps Engineer'], head: 'VP Engineering', mgrTitle: 'Engineering Manager' },
  { name: 'Product', size: 14, managers: 1, titles: ['Product Manager', 'Associate Product Manager', 'Business Analyst'], head: 'Head of Product', mgrTitle: 'Group Product Manager' },
  { name: 'Design', size: 11, managers: 1, titles: ['Product Designer', 'UX Researcher', 'Visual Designer'], head: 'Head of Design', mgrTitle: 'Design Lead' },
  { name: 'Sales', size: 44, managers: 3, titles: ['Account Executive', 'Sales Development Rep', 'Key Account Manager'], head: 'VP Sales', mgrTitle: 'Regional Sales Manager' },
  { name: 'Customer Success', size: 30, managers: 2, titles: ['Customer Success Manager', 'Support Engineer', 'Implementation Specialist'], head: 'Head of Customer Success', mgrTitle: 'Support Manager' },
  { name: 'Marketing', size: 17, managers: 1, titles: ['Content Marketer', 'Performance Marketer', 'Brand Designer'], head: 'Head of Marketing', mgrTitle: 'Marketing Manager' },
  { name: 'Human Resources', size: 10, managers: 1, titles: ['HR Executive', 'Talent Acquisition Specialist', 'HR Business Partner'], head: 'Head of HR', mgrTitle: 'HR Manager' },
  { name: 'Finance', size: 12, managers: 1, titles: ['Accountant', 'Financial Analyst', 'Payroll Specialist'], head: 'CFO', mgrTitle: 'Finance Manager' },
  { name: 'IT', size: 10, managers: 1, titles: ['IT Support Engineer', 'System Administrator', 'Security Analyst'], head: 'Head of IT', mgrTitle: 'IT Manager' },
  { name: 'Operations', size: 24, managers: 2, titles: ['Operations Executive', 'Facilities Coordinator', 'Procurement Specialist'], head: 'Head of Operations', mgrTitle: 'Operations Manager' },
];

const today = dayKey();
const DEMO_PASSWORD = 'demo1234';

async function main() {
  // The seed wipes the whole database. On anything but a local database it must be asked for explicitly.
  const local = /127\.0\.0\.1|localhost/.test(config.mongoUrl);
  if (!local && process.env.ALLOW_SEED !== 'yes') {
    throw new Error('Refusing to reset a remote database. Set ALLOW_SEED=yes if you really mean to wipe it and load demo data.');
  }
  await mongoose.connect(config.mongoUrl, mongoOptions());
  const dbName = mongoose.connection.db!.databaseName;
  console.log(`Resetting database "${dbName}"...`);
  await mongoose.connection.dropDatabase();
  await Promise.all(mongoose.modelNames().map((n) => mongoose.model(n).syncIndexes()));
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  await getSettings();

  // ---------- Platform owner ----------
  await User.create({ email: 'owner@acevector.example', name: 'Prashant Panwar', passwordHash: hash, isPlatformAdmin: true, demo: true });

  // ---------- Your company ----------
  const org = await Organization.create({ name: 'Ace Vector Demo Co', slug: 'demo-co', plan: 'internal', pricePerEmployeeInr: 0 });
  const orgId = org._id;
  const types = await LeaveType.insertMany([
    { orgId, name: 'Casual Leave', code: 'CL', daysPerYear: 12, color: '#2563eb' },
    { orgId, name: 'Sick Leave', code: 'SL', daysPerYear: 10, color: '#dc2626' },
    { orgId, name: 'Earned Leave', code: 'EL', daysPerYear: 15, color: '#059669' },
    { orgId, name: 'Unpaid Leave', code: 'UL', daysPerYear: null, color: '#6b7280' },
  ]);

  const usedEmails = new Set<string>();
  let code = 1000;
  const mkPerson = (o: Types.ObjectId, domain: string, data: Partial<Record<string, unknown>> & { name?: string }) => {
    const name = data.name ?? `${pick(FIRST)} ${pick(LAST)}`;
    let base = name.toLowerCase().replace(/[^a-z ]/g, '').replace(' ', '.');
    let email = `${base}@${domain}`;
    for (let i = 2; usedEmails.has(email); i++) email = `${base}${i}@${domain}`;
    usedEmails.add(email);
    return {
      _id: new Types.ObjectId(),
      orgId: o,
      email,
      phone: `+91 9${int(100000000, 999999999)}`,
      status: 'employee',
      employeeCode: `AV${String(++code).padStart(5, '0')}`,
      location: pick(CITIES),
      joiningDate: addDays(today, -int(60, 2400)),
      ...data,
      name,
    } as Record<string, any>;
  };

  const people: Record<string, any>[] = [];
  const ceo = mkPerson(orgId, 'democo.example', { name: 'Aarav Mehta', designation: 'Chief Executive Officer', location: 'Bengaluru' });
  people.push(ceo);
  const deptDocs: Record<string, Types.ObjectId> = {};
  const named: Record<string, Record<string, any>> = { ceo };

  for (const d of DEPTS) {
    const dept = await Department.create({ orgId, name: d.name });
    deptDocs[d.name] = dept._id;
    const headName = d.name === 'Human Resources' ? 'Neha Sharma' : d.name === 'IT' ? 'Vikram Rao' : undefined;
    const head = mkPerson(orgId, 'democo.example', { name: headName, designation: d.head, departmentId: dept._id, managerId: ceo._id });
    people.push(head);
    if (d.name === 'Human Resources') named.hr = head;
    if (d.name === 'IT') named.it = head;
    if (d.name === 'Engineering') named.engHead = head;
    const managers = Array.from({ length: d.managers }, (_, i) => {
      const m = mkPerson(orgId, 'democo.example', {
        name: d.name === 'Engineering' && i === 0 ? 'Arjun Nair' : undefined,
        designation: d.mgrTitle,
        departmentId: dept._id,
        managerId: head._id,
      });
      if (d.name === 'Engineering' && i === 0) named.manager = m;
      return m;
    });
    people.push(...managers);
    for (let i = 0; i < d.size - 1 - d.managers; i++) {
      const mgr = d.name === 'Engineering' && i < 14 ? managers[0] : pick(managers);
      const isPriya = d.name === 'Engineering' && i === 0;
      const p = mkPerson(orgId, 'democo.example', {
        name: isPriya ? 'Priya Iyer' : undefined,
        designation: isPriya ? 'Software Engineer' : pick(d.titles),
        departmentId: dept._id,
        managerId: mgr._id,
      });
      if (isPriya) named.employee = p;
      people.push(p);
    }
  }
  await Person.insertMany(people);
  const employees = people.filter((p) => p.status === 'employee');
  console.log(`Created ${employees.length} employees in ${DEPTS.length} departments`);

  // Leave balances
  const year = Number(today.slice(0, 4));
  await LeaveBalance.insertMany(
    employees.flatMap((p) =>
      types.map((t) => ({ orgId, personId: p._id, typeId: t._id, year, allowed: t.daysPerYear, used: t.daysPerYear == null ? int(0, 2) : int(0, Math.floor((t.daysPerYear as number) * 0.7)) })),
    ),
  );

  // Attendance: last 20 working days, plus a partly filled today
  const days: string[] = [];
  for (let d = addDays(today, -1); days.length < 20; d = addDays(d, -1)) if (!isWeekend(d)) days.push(d);
  const at = (day: string, h: number, m: number) => new Date(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+05:30`);
  const att: Record<string, any>[] = [];
  for (const p of employees) {
    for (const day of days) {
      const r = rnd();
      if (r < 0.05) att.push({ orgId, personId: p._id, date: day, status: 'on_leave', source: 'leave' });
      else if (r < 0.07) att.push({ orgId, personId: p._id, date: day, status: 'absent', source: 'system' });
      else {
        const late = r > 0.89;
        const half = r > 0.985;
        const inAt = late ? at(day, 9, int(46, 59)) : at(day, 9, int(5, 44));
        const outAt = half ? at(day, 13, int(0, 30)) : at(day, 18, int(15, 59));
        att.push({ orgId, personId: p._id, date: day, checkIn: inAt, checkOut: outAt, status: half ? 'half_day' : late ? 'late' : 'present' });
      }
    }
    if (!isWeekend(today) && p._id !== named.employee._id && rnd() < 0.72) {
      const late = rnd() > 0.88;
      att.push({ orgId, personId: p._id, date: today, checkIn: late ? at(today, 9, int(46, 59)) : at(today, 9, int(5, 44)), status: late ? 'late' : 'present' });
    }
  }
  await Attendance.insertMany(att, { ordered: false });
  console.log(`Created ${att.length} attendance records`);

  // Leave requests: pending ones for Arjun's team, some across the company, and approved history
  const arjunTeam = employees.filter((p) => String(p.managerId) === String(named.manager._id) && p._id !== named.employee._id);
  const leaves: Record<string, any>[] = [];
  const reasons = ['Family function', 'Personal work', 'Not feeling well', 'Travelling home', 'Medical appointment', 'Wedding in the family'];
  arjunTeam.slice(0, 3).forEach((p, i) => {
    const from = addDays(today, 5 + i * 4);
    leaves.push({ orgId, personId: p._id, typeId: types[i === 1 ? 1 : 0]._id, from, to: addDays(from, i === 2 ? 2 : 0), days: i === 2 ? 3 : 1, reason: reasons[i], status: 'pending', approverPersonId: named.manager._id, createdAt: new Date(Date.now() - (i + 1) * 20 * 3600_000) });
  });
  for (const p of sample(employees.filter((e) => !arjunTeam.includes(e)), 9)) {
    const from = addDays(today, int(3, 25));
    leaves.push({ orgId, personId: p._id, typeId: pick(types.slice(0, 3))._id, from, to: from, days: 1, reason: pick(reasons), status: 'pending', approverPersonId: p.managerId, createdAt: new Date(Date.now() - int(2, 40) * 3600_000) });
  }
  for (const p of sample(employees, 25)) {
    const from = addDays(today, -int(5, 40));
    leaves.push({ orgId, personId: p._id, typeId: pick(types.slice(0, 3))._id, from, to: from, days: 1, reason: pick(reasons), status: 'approved', approverPersonId: p.managerId, decidedAt: new Date(), createdAt: new Date(Date.now() - int(10, 50) * 86400_000) });
  }
  await LeaveRequest.insertMany(leaves);

  // ---------- Hiring ----------
  const jobs = await Job.insertMany([
    { orgId, title: 'Senior React Developer', departmentId: deptDocs.Engineering, location: 'Bengaluru (Hybrid)', description: 'Build the screens our customers use every day. You will own features end to end with a small team, from design review to release.', mustHave: ['React', 'TypeScript', 'Node.js'], niceToHave: ['AWS', 'Testing', 'MongoDB'], minYears: 4, hiringManagerPersonId: named.manager._id, stages: DEFAULT_STAGES },
    { orgId, title: 'DevOps Engineer', departmentId: deptDocs.Engineering, location: 'Pune', description: 'Run and automate our cloud: deployments, monitoring and cost.', mustHave: ['Docker', 'Kubernetes', 'AWS'], niceToHave: ['Terraform', 'CI/CD', 'Linux'], minYears: 3, hiringManagerPersonId: named.engHead._id, stages: DEFAULT_STAGES },
    { orgId, title: 'HR Executive', departmentId: deptDocs['Human Resources'], location: 'Gurugram', description: 'Own recruitment coordination and onboarding for new joiners.', mustHave: ['Recruitment', 'Onboarding'], niceToHave: ['Payroll', 'Excel', 'HRMS'], minYears: 2, hiringManagerPersonId: named.hr._id, stages: DEFAULT_STAGES },
    { orgId, title: 'Regional Sales Manager', departmentId: deptDocs.Sales, location: 'Mumbai', description: 'Lead a team of account executives across West India.', mustHave: ['Sales', 'CRM', 'Negotiation'], niceToHave: ['Salesforce', 'Lead Generation', 'Leadership'], minYears: 5, stages: DEFAULT_STAGES },
  ]);

  const resume = (name: string, title: string, skills: string[], years: number, notice: number) =>
    `${name}\n${title} | ${pick(CITIES)}\n\nSummary\n${title} with ${years} years of experience. Comfortable working with ${skills.slice(0, 2).join(' and ')} in fast-moving teams.\n\nExperience\n` +
    skills.map((s) => `- Delivered projects using ${s}, improving delivery speed and quality.`).join('\n') +
    `\n\nEducation\n${pick(['B.Tech in Computer Science', 'BCA', 'MBA (HR)', 'B.Com', 'MCA', 'B.E. Electronics'])}\n\nNotice period: ${notice} days`;

  const candidatePeople: Record<string, any>[] = [];
  const apps: Record<string, any>[] = [];
  const stagesFor = (score: number) => (score >= 85 ? pick(['tech_interview', 'hr_interview', 'selected']) : score >= 65 ? pick(['shortlisted', 'screening', 'hr_interview']) : pick(['screening', 'screening', 'rejected']));
  for (const job of jobs) {
    const pool = [...job.mustHave, ...job.niceToHave, ...sample(['Communication', 'Excel', 'Agile', 'Jira', 'Leadership', 'SQL', 'Python', 'Java'], 3)];
    for (let i = 0; i < 9; i++) {
      const name = `${pick(FIRST)} ${pick(LAST)}`;
      const skills = sample(pool, int(3, pool.length - 1));
      const years = int(1, 9);
      const text = resume(name, job.title, skills, years, pick([0, 15, 30, 60, 90]));
      const p = mkPerson(orgId, 'mail.example', { name, status: 'candidate', employeeCode: undefined, designation: undefined, joiningDate: undefined });
      candidatePeople.push(p);
      const { parsed, score } = scoreApplication(job, text);
      const stage = stagesFor(score.total);
      apps.push({ orgId, jobId: job._id, personId: p._id, stage, resumeText: text, parsed, score, history: [{ stage: 'applied', at: new Date(Date.now() - int(3, 20) * 86400_000), byName: name }, { stage: 'screening', at: new Date(Date.now() - int(1, 2) * 86400_000), byName: 'Automation', note: `Scored ${score.total}/100` }, ...(stage !== 'screening' ? [{ stage, at: new Date(), byName: named.hr.name }] : [])] });
    }
  }

  // Demo candidate with an open offer, and the new joiner who already accepted one
  const reactJob = jobs[0];
  const sneha = mkPerson(orgId, 'mail.example', { name: 'Sneha Reddy', status: 'candidate', employeeCode: undefined, designation: undefined, joiningDate: undefined });
  const snehaText = resume('Sneha Reddy', 'Senior Frontend Engineer', ['React', 'TypeScript', 'Node.js', 'AWS', 'Testing', 'MongoDB', 'Next.js'], 6, 30);
  const snehaScore = scoreApplication(reactJob, snehaText);
  const offerDate = addDays(today, 24);
  apps.push({ orgId, jobId: reactJob._id, personId: sneha._id, stage: 'offer_sent', resumeText: snehaText, parsed: snehaScore.parsed, score: snehaScore.score, offer: { ctcInr: 2400000, joiningDate: offerDate, designation: 'Senior Software Engineer', status: 'sent', sentAt: new Date() }, history: [{ stage: 'applied', at: new Date(Date.now() - 18 * 86400_000), byName: 'Sneha Reddy' }, { stage: 'tech_interview', at: new Date(Date.now() - 7 * 86400_000), byName: 'Arjun Nair' }, { stage: 'offer_sent', at: new Date(), byName: 'Neha Sharma', note: `Offer: ₹24,00,000 per year, joining ${offerDate}` }] });
  const joinDate = addDays(today, 10);
  const kabir = mkPerson(orgId, 'mail.example', { name: 'Kabir Singh', status: 'joiner', employeeCode: undefined, designation: 'Software Engineer', departmentId: deptDocs.Engineering, managerId: named.manager._id, joiningDate: joinDate });
  const kabirText = resume('Kabir Singh', 'Software Engineer', ['React', 'TypeScript', 'Node.js', 'Testing'], 4, 30);
  const kabirScore = scoreApplication(reactJob, kabirText);
  apps.push({ orgId, jobId: reactJob._id, personId: kabir._id, stage: 'offer_accepted', resumeText: kabirText, parsed: kabirScore.parsed, score: kabirScore.score, offer: { ctcInr: 1500000, joiningDate: joinDate, designation: 'Software Engineer', status: 'accepted', sentAt: new Date(Date.now() - 6 * 86400_000), respondedAt: new Date(Date.now() - 5 * 86400_000) }, history: [{ stage: 'offer_accepted', at: new Date(Date.now() - 5 * 86400_000), byName: 'Kabir Singh' }] });
  await Person.insertMany([...candidatePeople, sneha, kabir]);
  await Application.insertMany(apps);
  const tasks = joiningTasks(joinDate).map((t) => (['id_proof', 'education', 'verify_docs'].includes(t.key) ? { ...t, status: 'done', doneAt: new Date(), doneByName: t.owner === 'hr' ? 'Neha Sharma' : 'Kabir Singh', fileName: t.owner === 'joiner' ? `${t.key}.pdf` : undefined } : t));
  await JoiningPlan.create({ orgId, personId: kabir._id, joiningDate: joinDate, status: 'active', tasks });
  console.log(`Created ${jobs.length} jobs and ${apps.length} applications`);

  // Past hiring: closed roles with HR decisions already made, so the shortlist model has something to learn from.
  const pastDefs = SAMPLE_JOBS.filter((j) => ['DevOps Engineer', 'Data Analyst', 'Customer Support Lead'].includes(j.title));
  const pastJobs = await Job.insertMany(
    pastDefs.map((j) => ({ orgId, title: `${j.title} (earlier round)`, departmentId: j.title === 'Customer Support Lead' ? deptDocs['Customer Success'] ?? deptDocs.Engineering : deptDocs.Engineering, location: pick(CITIES), description: 'Closed role from an earlier hiring round.', mustHave: j.mustHave, niceToHave: j.niceToHave, minYears: j.minYears, status: 'closed', stages: DEFAULT_STAGES })),
  );
  const pastPeople: Record<string, any>[] = [];
  const pastApps: Record<string, any>[] = [];
  for (const row of makeRows(180, 11, pastDefs)) {
    const job = pastJobs[pastDefs.indexOf(pastDefs.find((d) => d.title === row.job.title)!)];
    const p = mkPerson(orgId, 'mail.example', { name: row.name, status: 'candidate', employeeCode: undefined, designation: undefined, joiningDate: undefined });
    pastPeople.push(p);
    const { parsed, score } = scoreApplication(job, row.resumeText);
    const stage = row.label ? pick(['shortlisted', 'hr_interview', 'tech_interview', 'selected']) : 'rejected';
    const appliedAt = new Date(Date.now() - int(60, 200) * 86400_000);
    pastApps.push({ orgId, jobId: job._id, personId: p._id, stage, resumeText: row.resumeText, parsed, score, history: [{ stage: 'applied', at: appliedAt, byName: row.name }, { stage: 'screening', at: appliedAt, byName: 'Automation' }, { stage, at: new Date(appliedAt.getTime() + int(2, 10) * 86400_000), byName: named.hr.name }] });
  }
  await Person.insertMany(pastPeople);
  await Application.insertMany(pastApps);
  const trained = await trainCompanyModel(orgId, 'Neha Sharma');
  const all = await Application.find({ orgId }, { jobId: 1, resumeText: 1 }).lean();
  const jobById = new Map([...jobs, ...pastJobs].map((j) => [String(j._id), j]));
  await Application.bulkWrite(await Promise.all(all.map(async (a) => ({ updateOne: { filter: { _id: a._id }, update: { $set: { 'score.ml': await mlScore(orgId, jobById.get(String(a.jobId)) ?? {}, a.resumeText ?? '') } } } }))));
  console.log(`Added ${pastApps.length} past decisions; shortlist model ${trained.trained ? `v${trained.version}: agrees with HR ${trained.accuracy}% (rules ${trained.rulesAccuracy}%), trained in ${trained.trainMs} ms` : trained.reason}`);

  // ---------- Demo logins ----------
  const logins: { email: string; person: Record<string, any>; role: Role }[] = [
    { email: 'admin@democo.example', person: named.ceo, role: 'company_admin' },
    { email: 'hr@democo.example', person: named.hr, role: 'hr' },
    { email: 'it@democo.example', person: named.it, role: 'it' },
    { email: 'manager@democo.example', person: named.manager, role: 'manager' },
    { email: 'employee@democo.example', person: named.employee, role: 'employee' },
    { email: 'joiner@democo.example', person: kabir, role: 'new_joiner' },
    { email: 'candidate@democo.example', person: sneha, role: 'candidate' },
  ];
  for (const l of logins) {
    const u = await User.create({ email: l.email, name: l.person.name, passwordHash: hash, demo: true });
    await Person.updateOne({ _id: l.person._id }, { userId: u._id });
    await Membership.create({ orgId, userId: u._id, role: l.role, personId: l.person._id });
  }
  const managerUser = await User.findOne({ email: 'manager@democo.example' });
  const hrUser = await User.findOne({ email: 'hr@democo.example' });
  await Notification.insertMany([
    { orgId, userId: managerUser!._id, title: 'Kabir Singh joins your team soon', body: `Joining on ${joinDate}. Assign a buddy and share a first-week plan.`, link: '/employee' },
    { orgId, userId: managerUser!._id, title: `Leave request from ${arjunTeam[0].name}`, body: '1 day', link: '/employee/approvals' },
    { orgId, userId: hrUser!._id, title: 'Strong match for Senior React Developer', body: `Sneha Reddy scored ${snehaScore.score.total}/100`, link: `/company/hiring/${reactJob._id}` },
  ]);

  // ---------- Assets: a laptop per person, extras by role, spare stock ----------
  const assets: Record<string, any>[] = [];
  const counters: Record<string, number> = {};
  const tag = (prefix: string) => `AV-${prefix}-${String((counters[prefix] = (counters[prefix] ?? 0) + 1)).padStart(4, '0')}`;
  const LAPTOPS = [
    { name: 'Dell Latitude 5440', cost: 78000 },
    { name: 'Lenovo ThinkPad E14 Gen 5', cost: 72000 },
    { name: 'Apple MacBook Air M3', cost: 114900 },
    { name: 'HP EliteBook 840 G10', cost: 96000 },
  ];
  const engId = deptDocs.Engineering.toString();
  const designId = deptDocs.Design.toString();
  for (const p of employees) {
    const dept = String(p.departmentId ?? '');
    const model = dept === designId || (dept === engId && rnd() < 0.3) ? LAPTOPS[2] : pick([LAPTOPS[0], LAPTOPS[1], LAPTOPS[3]]);
    const bought = p.joiningDate > addDays(today, -1095) ? p.joiningDate : addDays(today, -int(400, 1000));
    assets.push({ orgId, tag: tag('LAP'), type: 'laptop', name: model.name, serial: `SN${int(10000000, 99999999)}`, status: 'assigned', assignedTo: p._id, purchaseDate: bought, costInr: model.cost, warrantyUntil: addDays(bought, 1095), history: [{ action: `Handed to ${p.name}`, byName: 'Vikram Rao', at: new Date(bought + 'T10:00:00+05:30') }] });
    if (dept === engId || dept === designId) if (rnd() < 0.55) assets.push({ orgId, tag: tag('MON'), type: 'monitor', name: 'Dell P2423 24" monitor', status: 'assigned', assignedTo: p._id, purchaseDate: bought, costInr: 17500, warrantyUntil: addDays(bought, 1095), history: [{ action: `Handed to ${p.name}`, byName: 'Vikram Rao' }] });
    if (/Sales|Account|Customer Success/.test(p.designation ?? '') && rnd() < 0.6) assets.push({ orgId, tag: tag('HDS'), type: 'headset', name: 'Jabra Evolve2 40', status: 'assigned', assignedTo: p._id, purchaseDate: bought, costInr: 9500, history: [{ action: `Handed to ${p.name}`, byName: 'Vikram Rao' }] });
  }
  for (let i = 0; i < 5; i++) assets.push({ orgId, tag: tag('LAP'), type: 'laptop', name: LAPTOPS[i % 2].name, serial: `SN${int(10000000, 99999999)}`, status: 'in_stock', purchaseDate: addDays(today, -int(5, 40)), costInr: LAPTOPS[i % 2].cost, warrantyUntil: addDays(today, 1060), history: [{ action: 'Added to stock', byName: 'Vikram Rao' }] });
  assets.push({ orgId, tag: tag('LAP'), type: 'laptop', name: LAPTOPS[0].name, serial: `SN${int(10000000, 99999999)}`, status: 'reserved', reservedFor: kabir._id, purchaseDate: addDays(today, -20), costInr: LAPTOPS[0].cost, warrantyUntil: addDays(today, 1075), history: [{ action: 'Added to stock', byName: 'Vikram Rao' }, { action: 'Kept for Kabir Singh (joining)', byName: 'Automation' }] });
  for (let i = 0; i < 3; i++) assets.push({ orgId, tag: tag('LAP'), type: 'laptop', name: LAPTOPS[3].name, status: 'repair', purchaseDate: addDays(today, -900), costInr: LAPTOPS[3].cost, warrantyUntil: addDays(today, int(10, 50)), history: [{ action: 'Sent for repair', byName: 'Vikram Rao', note: pick(['Battery swelling', 'Keyboard keys not working', 'Screen flicker']) }] });
  for (let i = 0; i < 8; i++) assets.push({ orgId, tag: tag('MON'), type: 'monitor', name: 'Dell P2423 24" monitor', status: 'in_stock', purchaseDate: addDays(today, -60), costInr: 17500, history: [{ action: 'Added to stock', byName: 'Vikram Rao' }] });
  for (let i = 0; i < 4; i++) assets.push({ orgId, tag: tag('HDS'), type: 'headset', name: 'Jabra Evolve2 40', status: 'in_stock', purchaseDate: addDays(today, -60), costInr: 9500, history: [{ action: 'Added to stock', byName: 'Vikram Rao' }] });
  for (let i = 0; i < 6; i++) assets.push({ orgId, tag: tag('PHN'), type: 'phone', name: 'Samsung Galaxy A35 (sales)', status: 'assigned', assignedTo: pick(employees.filter((e) => /Sales Manager|Key Account/.test(e.designation ?? '')))._id, purchaseDate: addDays(today, -300), costInr: 30999, history: [] });
  await Asset.insertMany(assets);
  const assetByPerson = new Map(assets.filter((x) => x.type === 'laptop' && x.assignedTo).map((x) => [String(x.assignedTo), x]));

  // ---------- Helpdesk tickets (last 30 days) ----------
  const userIdOf = new Map<string, Types.ObjectId>();
  for (const m of await Membership.find({ orgId }).lean()) if (m.personId) userIdOf.set(String(m.personId), m.userId as Types.ObjectId);
  const SAMPLES: { category: 'it' | 'hr' | 'payroll' | 'facilities'; subject: string; description: string; priority: 'low' | 'normal' | 'high' | 'urgent'; reply: string }[] = [
    { category: 'it', subject: 'Laptop battery drains in two hours', description: 'Battery goes from full to 10% within two hours even on light work.', priority: 'normal', reply: 'Please run the battery report and share it. We may need to replace the battery.' },
    { category: 'it', subject: 'Cannot connect to office VPN', description: 'VPN client says authentication failed since this morning.', priority: 'high', reply: 'Your VPN certificate expired. I have issued a new one, please restart the client.' },
    { category: 'it', subject: 'Need access to the staging database', description: 'Working on the billing feature and need read access to staging.', priority: 'normal', reply: 'Access granted after manager approval.' },
    { category: 'it', subject: 'Outlook keeps asking for password', description: 'Prompt appears every few minutes.', priority: 'normal', reply: 'Cleared the cached credentials remotely. It should stop now.' },
    { category: 'it', subject: 'Laptop screen flickering', description: 'Flickers when the lid is moved.', priority: 'high', reply: 'Please bring the laptop to the IT desk, we will give you a spare while it is repaired.' },
    { category: 'it', subject: 'Request for a second monitor', description: 'Would help with design reviews.', priority: 'low', reply: 'One is in stock, collect it from the IT desk.' },
    { category: 'facilities', subject: 'AC not working on 3rd floor', description: 'East wing meeting rooms are very warm.', priority: 'high', reply: 'Technician is on the way.' },
    { category: 'facilities', subject: 'Access card stopped working', description: 'Card does not open the main door.', priority: 'urgent', reply: 'Card re-activated. Please try again.' },
    { category: 'hr', subject: 'How many casual leaves can I carry forward?', description: 'I have 5 casual leaves left this year.', priority: 'low', reply: 'Casual leave does not carry forward. Earned leave carries up to the limit in the policy.' },
    { category: 'hr', subject: 'Experience letter for visa application', description: 'Need an experience letter on letterhead for my visa.', priority: 'normal', reply: 'Letter prepared and shared by email.' },
    { category: 'hr', subject: 'Update my address in records', description: 'I moved to a new flat last month.', priority: 'low', reply: 'Updated. Please also update it in the bank details if needed.' },
    { category: 'hr', subject: 'Work from home for a week', description: 'Family function out of town, can I work remotely?', priority: 'normal', reply: 'Approved by your manager, please follow the remote work policy.' },
    { category: 'payroll', subject: 'Payslip shows wrong HRA', description: 'November payslip HRA is lower than my offer letter.', priority: 'high', reply: 'Checked: it was a proration error. Difference will be paid in December.' },
    { category: 'payroll', subject: 'Form 16 for last year', description: 'Need Form 16 for filing returns.', priority: 'normal', reply: 'Shared in your email.' },
    { category: 'payroll', subject: 'Reimbursement not received', description: 'Submitted travel bills two months ago.', priority: 'normal', reply: 'Approved, will be paid with this month salary.' },
  ];
  const SLA: Record<string, number> = { urgent: 4, high: 8, normal: 24, low: 72 };
  const handlers = { it: { id: userIdOf.get(String(named.it._id))!, name: named.it.name }, hr: { id: userIdOf.get(String(named.hr._id))!, name: named.hr.name } };
  const askers = [named.employee, named.employee, named.manager, ...sample(employees, 40)];
  const ticketDocs: Record<string, any>[] = [];
  for (let i = 0; i < 46; i++) {
    const smp = SAMPLES[i % SAMPLES.length];
    const who = askers[i % askers.length];
    const created = new Date(Date.now() - (i < 8 ? rnd() * 2 : 2 + rnd() * 28) * 86400_000);
    const team = TEAM_FOR[smp.category];
    const due = new Date(created.getTime() + SLA[smp.priority] * 3600_000);
    const h = handlers[team];
    const status = i < 4 ? 'open' : i < 8 ? 'in_progress' : i < 10 ? 'waiting' : i < 14 ? 'resolved' : 'closed';
    const responded = status !== 'open';
    const firstResponse = responded ? new Date(created.getTime() + rnd() * SLA[smp.priority] * 0.6 * 3600_000) : undefined;
    const late = rnd() < 0.12;
    const resolvedAt = ['resolved', 'closed'].includes(status) ? new Date(created.getTime() + (late ? 1.4 : 0.3 + rnd() * 0.6) * SLA[smp.priority] * 3600_000) : undefined;
    const comments: Record<string, any>[] = [];
    if (responded) comments.push({ byName: h.name, byUserId: h.id, text: smp.reply, kind: 'reply', at: firstResponse });
    if (status === 'waiting') comments.push({ byName: h.name, byUserId: h.id, text: 'Waiting for your reply before we continue.', kind: 'reply', at: new Date(firstResponse!.getTime() + 600_000) });
    if (resolvedAt) comments.push({ byName: 'System', text: `${h.name} marked this resolved`, kind: 'system', at: resolvedAt });
    ticketDocs.push({
      orgId,
      number: 0,
      requesterPersonId: who._id,
      requesterUserId: userIdOf.get(String(who._id)) ?? new Types.ObjectId(),
      category: smp.category,
      team,
      subject: smp.subject,
      description: smp.description,
      priority: smp.priority,
      status,
      assigneeUserId: responded ? h.id : undefined,
      assigneeName: responded ? h.name : undefined,
      assetId: smp.category === 'it' && /aptop|screen|battery/i.test(smp.subject) ? assetByPerson.get(String(who._id))?._id : undefined,
      dueAt: due,
      breached: (!resolvedAt && due < new Date()) || late,
      firstResponseAt: firstResponse,
      resolvedAt,
      comments,
      createdAt: created,
      updatedAt: resolvedAt ?? firstResponse ?? created,
    });
  }
  ticketDocs.sort((x, y) => x.createdAt - y.createdAt).forEach((t, i) => (t.number = 1001 + i));
  await Ticket.insertMany(ticketDocs, { timestamps: false } as never);
  console.log(`Created ${assets.length} assets and ${ticketDocs.length} helpdesk tickets`);

  // ---------- Policies ----------
  await PolicyDoc.insertMany(POLICIES.map((p) => ({ ...p, orgId })));

  // ---------- Payroll: salaries by level, and the last three months paid ----------
  const ctcFor = (title = '') => {
    const band: [number, number] =
      /Chief|CFO/.test(title) ? [5_000_000, 7_000_000]
      : /^VP|^Head of/.test(title) ? [3_200_000, 4_800_000]
      : /Manager|Lead|Partner/.test(title) && !/Associate|Customer Success Manager|Key Account/.test(title) ? [1_700_000, 2_800_000]
      : /Senior|Product Manager|Security|DevOps|Key Account|Financial Analyst/.test(title) ? [1_100_000, 2_000_000]
      : /Executive|Coordinator|Support Engineer|IT Support|Sales Development|Accountant/.test(title) ? [240_000, 520_000]
      : [500_000, 1_200_000];
    return Math.round(int(band[0], band[1]) / 10_000) * 10_000;
  };
  await Salary.insertMany(
    employees.map((p) => ({ orgId, personId: p._id, ctcAnnual: ctcFor(p.designation), ptState: ptStateFor(p.location), pf: true, effectiveFrom: p.joiningDate?.slice(0, 7), updatedByName: named.hr.name })),
  );
  const thisMonth = currentMonth();
  const paidMonths = [3, 2, 1].map((n) => {
    const d = new Date(`${thisMonth}-15T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - n);
    return d.toISOString().slice(0, 7);
  });
  for (const m of paidMonths) {
    const run = await buildRun(orgId, m, named.hr.name);
    const lastDay = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0));
    await PayrollRun.updateOne({ _id: run!._id }, { status: 'finalised', finalisedAt: lastDay, finalisedByName: named.hr.name });
    await Payslip.updateMany({ runId: run!._id }, { status: 'finalised' });
  }
  console.log(`Set ${employees.length} salaries and finalised payroll for ${paidMonths.join(', ')}`);

  // ---------- Automation history (last 30 days) ----------
  const runs: Record<string, any>[] = [];
  const weights: [string, number][] = [['auto_screen', 40], ['candidate_updates', 30], ['leave_notify', 55], ['leave_attendance', 45], ['onboarding_plan', 5], ['joining_activation', 4], ['leave_escalation', 6], ['laptop_reserve', 5], ['asset_handover', 4], ['ticket_route', 46], ['ticket_sla', 7], ['ticket_autoclose', 9], ['shortlist_retrain', 2]];
  for (const [key, n] of weights) {
    const t = TEMPLATES.find((x) => x.key === key)!;
    for (let i = 0; i < n; i++) runs.push({ orgId, key, trigger: t.trigger, status: rnd() < 0.02 ? 'failed' : 'done', minutesSaved: t.minutesSaved, steps: [{ action: t.name, result: 'Completed' }], at: new Date(Date.now() - rnd() * 30 * 86400_000) });
  }
  await AutomationRun.insertMany(runs);

  // ---------- Two small SaaS customers ----------
  const extra: { name: string; slug: string; plan: 'growth' | 'starter'; price: number; size: number }[] = [
    { name: 'Northwind Labs', slug: 'northwind', plan: 'growth', price: 150, size: 42 },
    { name: 'Bluepeak Retail', slug: 'bluepeak', plan: 'starter', price: 120, size: 26 },
  ];
  const extraOrgs: Types.ObjectId[] = [];
  for (const e of extra) {
    const o = await Organization.create({ name: e.name, slug: e.slug, plan: e.plan, pricePerEmployeeInr: e.price });
    extraOrgs.push(o._id);
    const domain = `${e.slug}.example`;
    const dept = await Department.create({ orgId: o._id, name: 'Operations' });
    const boss = mkPerson(o._id, domain, { designation: 'Founder', departmentId: dept._id });
    const staff = Array.from({ length: e.size - 1 }, () => mkPerson(o._id, domain, { designation: pick(['Associate', 'Executive', 'Analyst', 'Engineer']), departmentId: dept._id, managerId: boss._id }));
    await Person.insertMany([boss, ...staff]);
    await LeaveType.insertMany([{ orgId: o._id, name: 'Casual Leave', code: 'CL', daysPerYear: 12 }, { orgId: o._id, name: 'Sick Leave', code: 'SL', daysPerYear: 8 }]);
    await PolicyDoc.create({ ...POLICIES[0], orgId: o._id });
    const a2: Record<string, any>[] = [];
    for (const p of [boss, ...staff]) for (const day of days) a2.push({ orgId: o._id, personId: p._id, date: day, status: 'present', checkIn: at(day, 9, int(10, 40)), checkOut: at(day, 18, int(10, 50)) });
    await Attendance.insertMany(a2);
  }

  // ---------- 45 days of metered usage ----------
  const usage: Record<string, any>[] = [];
  const profiles = [
    { orgId, people: employees.length, aiPerHead: 0.35 },
    { orgId: extraOrgs[0], people: 42, aiPerHead: 0.3 },
    { orgId: extraOrgs[1], people: 26, aiPerHead: 0.15 },
  ];
  for (let i = 45; i >= 1; i--) {
    const day = addDays(today, -i);
    const f = isWeekend(day) ? 0.08 : 1;
    for (const p of profiles) {
      const requests = Math.round(p.people * int(55, 75) * f);
      const q = Math.round(p.people * p.aiPerHead * f * (0.8 + rnd() * 0.4));
      const hits = Math.round(q * (0.3 + rnd() * 0.15));
      usage.push({ orgId: p.orgId, day, requests, serverMs: Math.round(requests * (14 + rnd() * 10)), responseBytes: requests * int(3000, 6000), emails: Math.round(p.people * 0.4 * f), aiQuestions: q, aiCacheHits: hits, aiCostUsd: 0, aiEstimatedCostUsd: (q - hits) * (0.018 + rnd() * 0.006), resumesScored: p.orgId === orgId ? Math.round(int(2, 9) * f) : 0 });
    }
  }
  await UsageDaily.insertMany(usage);
  const lastMonth = addDays(today.slice(0, 8) + '01', -1).slice(0, 7);
  await Bill.insertMany([
    { month: lastMonth, provider: 'App server (Render Standard)', amountUsd: 25 },
    { month: lastMonth, provider: 'Database (MongoDB Atlas M10)', amountUsd: 61.4 },
    { month: lastMonth, provider: 'Frontend hosting (Vercel Pro)', amountUsd: 20 },
    { month: lastMonth, provider: 'Queue / cache (Redis)', amountUsd: 10 },
  ]);

  console.log('\nDemo ready. Every demo account uses the password: ' + DEMO_PASSWORD);
  console.log(['owner@acevector.example (platform)', ...logins.map((l) => `${l.email} (${l.role})`)].join('\n'));
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error(e);
  await mongoose.disconnect();
  process.exit(1);
});

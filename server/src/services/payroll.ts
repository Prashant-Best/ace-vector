/**
 * Simple Indian payroll. Every rule lives in this file:
 *
 *  Salary split (monthly, from annual CTC):
 *    Basic = 40% of monthly CTC · HRA = 50% of Basic · Special allowance = the rest of gross.
 *    Employer PF and employer ESI come out of CTC, so gross = CTC − employer contributions.
 *  Unpaid days (LOP): absent = 1 day, half day = ½ day, approved Unpaid Leave = 1 day per working day.
 *    Pay is prorated by calendar days: paid days ÷ days in month.
 *  Employee deductions:
 *    PF   12% of earned Basic, capped at ₹1,800 (12% of the ₹15,000 wage ceiling). Employer pays the same.
 *    ESI  0.75% of earned gross when monthly gross is ₹21,000 or less. Employer pays 3.25%.
 *    PT   Professional Tax by state, on earned gross (simplified monthly slabs below).
 *    TDS  Income tax on the new regime: yearly gross − ₹75,000 standard deduction, slabs below,
 *         no tax up to ₹12 lakh taxable (rebate) with marginal relief, plus 4% cess; spread evenly over 12 months.
 *
 * These are simplified rules for a first version: check them with your CA before paying real salaries.
 */
import type { Types } from 'mongoose';
import { Department } from '../models/core.js';
import { LeaveRequest, LeaveType, Person, Attendance } from '../models/people.js';
import { Payslip, PayrollRun, Salary } from '../models/payroll.js';
import { addDays, isWeekend } from '../lib/http.js';

const r = (n: number) => Math.round(n);

export const PF_CAP = 1800;
export const ESI_LIMIT = 21000;
export const STANDARD_DEDUCTION = 75000;

/** City → state, for the Professional Tax default. */
const CITY_STATE: [RegExp, string][] = [
  [/bengaluru|bangalore|mysuru/i, 'KA'],
  [/mumbai|pune|nagpur|thane/i, 'MH'],
  [/hyderabad/i, 'TG'],
  [/chennai|coimbatore/i, 'TN'],
  [/kolkata/i, 'WB'],
  [/ahmedabad|surat|vadodara/i, 'GJ'],
  [/gurugram|gurgaon/i, 'HR'],
  [/noida|lucknow/i, 'UP'],
  [/delhi/i, 'DL'],
];
export const ptStateFor = (location?: string | null) => CITY_STATE.find(([re]) => re.test(location ?? ''))?.[1] ?? '';

export const PT_STATES: Record<string, string> = {
  KA: 'Karnataka', MH: 'Maharashtra', TG: 'Telangana', TN: 'Tamil Nadu', WB: 'West Bengal', GJ: 'Gujarat',
  HR: 'Haryana (no PT)', UP: 'Uttar Pradesh (no PT)', DL: 'Delhi (no PT)', '': 'No Professional Tax',
};

/** Monthly Professional Tax on earned gross. Simplified slabs; February is ₹300 in Maharashtra. */
export function professionalTax(state: string, gross: number, month: string) {
  switch (state) {
    case 'KA':
      return gross >= 25000 ? 200 : 0;
    case 'MH':
      return gross > 10000 ? (month.endsWith('-02') ? 300 : 200) : gross > 7500 ? 175 : 0;
    case 'TG':
      return gross > 20000 ? 200 : gross > 15000 ? 150 : 0;
    case 'TN': {
      // Tamil Nadu charges per half-year; this is the half-yearly amount spread over six months.
      const half = gross * 6;
      const t = half > 75000 ? 1250 : half > 60000 ? 1025 : half > 45000 ? 690 : half > 30000 ? 315 : half > 21000 ? 135 : 0;
      return r(t / 6);
    }
    case 'WB':
      return gross > 40000 ? 200 : gross > 25000 ? 150 : gross > 15000 ? 130 : gross > 10000 ? 110 : 0;
    case 'GJ':
      return gross >= 12000 ? 200 : 0;
    default:
      return 0;
  }
}

/** Yearly income tax on the new regime for a taxable income (after the standard deduction). */
export function newRegimeTax(taxable: number) {
  if (taxable <= 1_200_000) return 0; // rebate: no tax up to ₹12 lakh
  const slabs: [number, number][] = [[400_000, 0], [800_000, 0.05], [1_200_000, 0.1], [1_600_000, 0.15], [2_000_000, 0.2], [2_400_000, 0.25], [Infinity, 0.3]];
  let tax = 0;
  let prev = 0;
  for (const [upto, rate] of slabs) {
    if (taxable > prev) tax += (Math.min(taxable, upto) - prev) * rate;
    prev = upto;
  }
  tax = Math.min(tax, taxable - 1_200_000); // marginal relief just above ₹12 lakh
  const surcharge = taxable > 20_000_000 ? 0.25 : taxable > 10_000_000 ? 0.15 : taxable > 5_000_000 ? 0.1 : 0;
  return r(tax * (1 + surcharge) * 1.04);
}

/** The full-month split of an annual CTC. */
export function breakup(ctcAnnual: number, pf = true) {
  const monthly = ctcAnnual / 12;
  const basic = r(monthly * 0.4);
  const hra = r(basic * 0.5);
  const employerPf = pf ? Math.min(r(basic * 0.12), PF_CAP) : 0;
  const afterPf = monthly - employerPf;
  const esi = afterPf / 1.0325 <= ESI_LIMIT;
  const gross = r(esi ? afterPf / 1.0325 : afterPf);
  const employerEsi = esi ? r(monthly - employerPf - gross) : 0;
  return { monthly: r(monthly), basic, hra, special: gross - basic - hra, gross, employerPf, employerEsi, esi };
}

export function daysIn(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export const monthStart = (month: string) => `${month}-01`;
export const monthEnd = (month: string) => `${month}-${String(daysIn(month)).padStart(2, '0')}`;

interface Inputs {
  month: string;
  ctcAnnual: number;
  pf: boolean;
  ptState: string;
  notEmployedDays: number;
  lopDays: number;
  bonus: number;
  otherDeduction: number;
}

/** Works out one payslip's lines and totals. Pure: same inputs, same payslip. */
export function calculate(i: Inputs) {
  const days = daysIn(i.month);
  const full = breakup(i.ctcAnnual, i.pf);
  const paidDays = Math.max(0, days - i.notEmployedDays - i.lopDays);
  const f = paidDays / days;

  const earnings = [
    { code: 'BASIC', label: 'Basic', amount: r(full.basic * f) },
    { code: 'HRA', label: 'House rent allowance', amount: r(full.hra * f) },
    { code: 'SPECIAL', label: 'Special allowance', amount: r(full.special * f) },
  ];
  if (i.bonus > 0) earnings.push({ code: 'BONUS', label: 'Bonus / other earning', amount: r(i.bonus) });
  const gross = earnings.reduce((a, e) => a + e.amount, 0);
  const basicEarned = earnings[0].amount;

  const pfAmt = i.pf ? Math.min(r(basicEarned * 0.12), PF_CAP) : 0;
  const esiEmp = full.esi ? Math.ceil(gross * 0.0075) : 0;
  const esiEr = full.esi ? Math.ceil(gross * 0.0325) : 0;
  const pt = paidDays > 0 ? professionalTax(i.ptState, gross, i.month) : 0;
  const yearlyTax = newRegimeTax(Math.max(0, full.gross * 12 - STANDARD_DEDUCTION));
  const tds = r((yearlyTax / 12) * f);

  const deductions = [
    { code: 'PF', label: 'Provident Fund', amount: pfAmt },
    { code: 'ESI', label: 'ESI', amount: esiEmp },
    { code: 'PT', label: 'Professional Tax', amount: pt },
    { code: 'TDS', label: 'Income tax (TDS)', amount: tds },
  ].filter((d) => d.amount > 0);
  if (i.otherDeduction > 0) deductions.push({ code: 'OTHER', label: 'Other deduction', amount: r(i.otherDeduction) });
  const totalDeductions = deductions.reduce((a, d) => a + d.amount, 0);

  const employer = [
    { code: 'PF_ER', label: 'Employer PF', amount: pfAmt },
    { code: 'ESI_ER', label: 'Employer ESI', amount: esiEr },
  ].filter((d) => d.amount > 0);

  return {
    daysInMonth: days,
    paidDays,
    earnings,
    deductions,
    employer,
    gross,
    totalDeductions,
    net: gross - totalDeductions,
    employerCost: gross + employer.reduce((a, e) => a + e.amount, 0),
    yearlyTax,
  };
}

/** Unpaid days for each person in a month: absences, half days, and approved Unpaid Leave on working days. */
async function unpaidDays(orgId: Types.ObjectId, month: string, personIds: Types.ObjectId[]) {
  const from = monthStart(month);
  const to = monthEnd(month);
  const out = new Map<string, number>();
  const add = (pid: unknown, n: number) => out.set(String(pid), (out.get(String(pid)) ?? 0) + n);
  const att = await Attendance.find({ orgId, personId: { $in: personIds }, date: { $gte: from, $lte: to }, status: { $in: ['absent', 'half_day'] } }, { personId: 1, status: 1 }).lean();
  for (const a of att) add(a.personId, a.status === 'absent' ? 1 : 0.5);
  const unpaidTypes = await LeaveType.find({ orgId, code: 'UL' }, { _id: 1 }).lean();
  if (unpaidTypes.length) {
    const leaves = await LeaveRequest.find({ orgId, personId: { $in: personIds }, status: 'approved', typeId: { $in: unpaidTypes.map((t) => t._id) }, from: { $lte: to }, to: { $gte: from } }, { personId: 1, from: 1, to: 1 }).lean();
    for (const l of leaves) {
      for (let d = l.from < from ? from : l.from; d <= (l.to > to ? to : l.to); d = addDays(d, 1)) if (!isWeekend(d)) add(l.personId, 1);
    }
  }
  return out;
}

/** People to pay in a month: employees who had joined by month end, and leavers who left during it. */
async function payablePeople(orgId: Types.ObjectId, month: string) {
  const from = monthStart(month);
  const to = monthEnd(month);
  return Person.find(
    {
      orgId,
      $or: [{ status: 'employee' }, { status: 'alumni', exitDate: { $gte: from } }],
      $and: [{ $or: [{ joiningDate: { $lte: to } }, { joiningDate: { $exists: false } }, { joiningDate: null }] }],
    },
    { name: 1, employeeCode: 1, designation: 1, departmentId: 1, location: 1, joiningDate: 1, exitDate: 1 },
  ).lean();
}

function notEmployed(month: string, joiningDate?: string | null, exitDate?: string | null) {
  const from = monthStart(month);
  const to = monthEnd(month);
  let n = 0;
  if (joiningDate && joiningDate > from) n += Math.round((Date.parse(joiningDate) - Date.parse(from)) / 86400_000);
  if (exitDate && exitDate < to) n += Math.round((Date.parse(to) - Date.parse(exitDate)) / 86400_000);
  return Math.min(n, daysIn(month));
}

type Slip = InstanceType<typeof Payslip>;

/** Recalculates one draft payslip after HR changes its unpaid days, bonus or deduction. */
export function recalcSlip(slip: Slip, pf: boolean) {
  slip.lopDays = slip.lopOverride ?? slip.lopFromAttendance ?? 0;
  const c = calculate({
    month: slip.month,
    ctcAnnual: slip.ctcAnnual ?? 0,
    pf,
    ptState: slip.ptState ?? '',
    notEmployedDays: slip.notEmployedDays ?? 0,
    lopDays: slip.lopDays,
    bonus: slip.bonus ?? 0,
    otherDeduction: slip.otherDeduction ?? 0,
  });
  slip.set({ ...c });
}

/**
 * Builds or rebuilds a month's draft payroll. HR's changes on existing draft payslips
 * (unpaid-day override, bonus, other deduction, note) are kept.
 */
export async function buildRun(orgId: Types.ObjectId, month: string, byName: string) {
  let run = await PayrollRun.findOne({ orgId, month });
  if (run?.status === 'finalised') throw new Error('This month is already finalised');
  run ??= await PayrollRun.create({ orgId, month, status: 'draft', createdByName: byName });

  const people = await payablePeople(orgId, month);
  const ids = people.map((p) => p._id);
  const [salaries, depts, lop, existing] = await Promise.all([
    Salary.find({ orgId, personId: { $in: ids } }).lean(),
    Department.find({ orgId }, { name: 1 }).lean(),
    unpaidDays(orgId, month, ids),
    Payslip.find({ orgId, month }),
  ]);
  const salaryOf = new Map(salaries.map((s) => [String(s.personId), s]));
  const deptOf = new Map(depts.map((d) => [String(d._id), d.name]));
  const prev = new Map(existing.map((s) => [String(s.personId), s]));

  const missing: { personId: Types.ObjectId; name: string }[] = [];
  const keep = new Set<string>();
  const ops = [];
  for (const p of people) {
    const s = salaryOf.get(String(p._id));
    if (!s) {
      missing.push({ personId: p._id, name: p.name });
      continue;
    }
    keep.add(String(p._id));
    const old = prev.get(String(p._id));
    const adj = { lopOverride: old?.lopOverride ?? null, bonus: old?.bonus ?? 0, otherDeduction: old?.otherDeduction ?? 0, note: old?.note };
    const lopFromAttendance = lop.get(String(p._id)) ?? 0;
    const notEmployedDays = notEmployed(month, p.joiningDate, p.exitDate);
    const lopDays = adj.lopOverride ?? lopFromAttendance;
    const c = calculate({ month, ctcAnnual: s.ctcAnnual, pf: s.pf ?? true, ptState: s.ptState ?? '', notEmployedDays, lopDays, bonus: adj.bonus, otherDeduction: adj.otherDeduction });
    ops.push({
      updateOne: {
        filter: { orgId, month, personId: p._id },
        update: {
          $set: {
            runId: run._id,
            status: 'draft',
            name: p.name,
            employeeCode: p.employeeCode,
            designation: p.designation,
            department: p.departmentId ? deptOf.get(String(p.departmentId)) : undefined,
            location: p.location,
            ctcAnnual: s.ctcAnnual,
            ptState: s.ptState ?? '',
            notEmployedDays,
            lopFromAttendance,
            lopDays,
            ...adj,
            ...c,
          },
        },
        upsert: true,
      },
    });
  }
  if (ops.length) await Payslip.bulkWrite(ops);
  const gone = existing.filter((s) => !keep.has(String(s.personId))).map((s) => s._id);
  if (gone.length) await Payslip.deleteMany({ _id: { $in: gone } });
  run.missingSalary = missing as never;
  await run.save();
  await refreshTotals(run._id);
  return PayrollRun.findById(run._id).lean();
}

export async function refreshTotals(runId: Types.ObjectId) {
  const [t] = await Payslip.aggregate([
    { $match: { runId } },
    { $group: { _id: null, people: { $sum: 1 }, gross: { $sum: '$gross' }, deductions: { $sum: '$totalDeductions' }, net: { $sum: '$net' }, employerCost: { $sum: '$employerCost' }, lopDays: { $sum: '$lopDays' } } },
  ]);
  await PayrollRun.updateOne({ _id: runId }, { totals: t ? { people: t.people, gross: t.gross, deductions: t.deductions, net: t.net, employerCost: t.employerCost, lopDays: t.lopDays } : { people: 0, gross: 0, deductions: 0, net: 0, employerCost: 0, lopDays: 0 } });
}

/** The payroll month to work on now: this month (India time). */
export function currentMonth(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);
}

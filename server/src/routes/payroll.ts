import { Router } from 'express';
import { z } from 'zod';
import { requirePerm } from '../auth/session.js';
import { badRequest, notFound, parse } from '../lib/http.js';
import { Membership } from '../models/core.js';
import { Person } from '../models/people.js';
import { Payslip, PayrollRun, Salary } from '../models/payroll.js';
import { audit, notifyUser } from '../services/audit.js';
import { breakup, buildRun, calculate, currentMonth, PT_STATES, ptStateFor, recalcSlip, refreshTotals } from '../services/payroll.js';

export const payrollRouter = Router();

const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must look like 2026-12');
const monthParam = (v: unknown) => parse(MONTH, v);

// ---------------- Salaries (admin and HR) ----------------

payrollRouter.get('/payroll/salaries', async (req, res) => {
  const a = requirePerm(req, 'payroll.manage');
  const people = await Person.find({ orgId: a.orgId, status: { $in: ['employee', 'joiner'] } }, { name: 1, employeeCode: 1, designation: 1, location: 1, status: 1 }).sort({ name: 1 }).lean();
  const salaries = new Map((await Salary.find({ orgId: a.orgId }).lean()).map((s) => [String(s.personId), s]));
  res.json({
    states: PT_STATES,
    people: people.map((p) => {
      const s = salaries.get(String(p._id));
      return {
        _id: p._id,
        name: p.name,
        employeeCode: p.employeeCode,
        designation: p.designation,
        location: p.location,
        status: p.status,
        salary: s ? { ctcAnnual: s.ctcAnnual, ptState: s.ptState, pf: s.pf, effectiveFrom: s.effectiveFrom, updatedAt: s.updatedAt, monthlyGross: breakup(s.ctcAnnual, s.pf).gross } : null,
        suggestedPtState: ptStateFor(p.location),
      };
    }),
  });
});

const salaryBody = z.object({
  ctcAnnual: z.number().min(60000, 'CTC looks too low').max(100_000_000),
  ptState: z.enum(Object.keys(PT_STATES) as [string, ...string[]]),
  pf: z.boolean(),
});

/** A full-month preview of a salary, used while HR types it in. */
payrollRouter.post('/payroll/salaries/preview', async (req, res) => {
  requirePerm(req, 'payroll.manage');
  const b = parse(salaryBody, req.body);
  res.json({ breakup: breakup(b.ctcAnnual, b.pf), month: calculate({ month: currentMonth(), ...b, notEmployedDays: 0, lopDays: 0, bonus: 0, otherDeduction: 0 }) });
});

payrollRouter.put('/payroll/salaries/:personId', async (req, res) => {
  const a = requirePerm(req, 'payroll.manage');
  const b = parse(salaryBody, req.body);
  const person = await Person.findOne({ _id: req.params.personId, orgId: a.orgId }, { name: 1 }).lean();
  if (!person) throw notFound('Person not found');
  const before = await Salary.findOne({ orgId: a.orgId, personId: person._id }, { ctcAnnual: 1 }).lean();
  await Salary.updateOne({ orgId: a.orgId, personId: person._id }, { $set: { ...b, effectiveFrom: currentMonth(), updatedByName: a.name } }, { upsert: true });
  await audit(a, before ? 'payroll.salary_changed' : 'payroll.salary_set', person.name, { from: before?.ctcAnnual, to: b.ctcAnnual });
  res.json({ ok: true });
});

// ---------------- Monthly runs (admin and HR) ----------------

payrollRouter.get('/payroll/runs', async (req, res) => {
  const a = requirePerm(req, 'payroll.manage');
  const runs = await PayrollRun.find({ orgId: a.orgId }, { month: 1, status: 1, totals: 1, finalisedAt: 1, finalisedByName: 1, missingSalary: 1 }).sort({ month: -1 }).limit(24).lean();
  const people = await Person.countDocuments({ orgId: a.orgId, status: 'employee' });
  const withSalary = await Salary.countDocuments({ orgId: a.orgId });
  res.json({ runs, current: currentMonth(), people, withSalary });
});

payrollRouter.post('/payroll/runs', async (req, res) => {
  const a = requirePerm(req, 'payroll.manage');
  const { month } = parse(z.object({ month: MONTH }), req.body);
  if (month > currentMonth()) throw badRequest('You can only run payroll up to the current month');
  const exists = await PayrollRun.findOne({ orgId: a.orgId, month }, { _id: 1 }).lean();
  if (exists) throw badRequest('Payroll for this month already exists');
  const run = await buildRun(a.orgId, month, a.name);
  await audit(a, 'payroll.run_started', month, { people: run?.totals?.people });
  res.status(201).json({ run });
});

payrollRouter.get('/payroll/runs/:month', async (req, res) => {
  const a = requirePerm(req, 'payroll.manage');
  const month = monthParam(req.params.month);
  const run = await PayrollRun.findOne({ orgId: a.orgId, month }).lean();
  if (!run) throw notFound('No payroll for this month yet');
  const payslips = await Payslip.find({ runId: run._id }, { name: 1, employeeCode: 1, designation: 1, department: 1, lopDays: 1, lopFromAttendance: 1, lopOverride: 1, notEmployedDays: 1, paidDays: 1, daysInMonth: 1, gross: 1, totalDeductions: 1, net: 1, bonus: 1, otherDeduction: 1, note: 1 }).sort({ name: 1 }).lean();
  res.json({ run, payslips });
});

payrollRouter.post('/payroll/runs/:month/recalculate', async (req, res) => {
  const a = requirePerm(req, 'payroll.manage');
  const month = monthParam(req.params.month);
  const run = await PayrollRun.findOne({ orgId: a.orgId, month }, { status: 1 }).lean();
  if (!run) throw notFound('No payroll for this month yet');
  if (run.status === 'finalised') throw badRequest('This month is finalised and can no longer change');
  res.json({ run: await buildRun(a.orgId, month, a.name) });
});

payrollRouter.delete('/payroll/runs/:month', async (req, res) => {
  const a = requirePerm(req, 'payroll.manage');
  const month = monthParam(req.params.month);
  const run = await PayrollRun.findOne({ orgId: a.orgId, month }, { status: 1 }).lean();
  if (!run) throw notFound('No payroll for this month yet');
  if (run.status === 'finalised') throw badRequest('A finalised month cannot be deleted');
  await Payslip.deleteMany({ runId: run._id });
  await PayrollRun.deleteOne({ _id: run._id });
  await audit(a, 'payroll.run_deleted', month);
  res.json({ ok: true });
});

payrollRouter.patch('/payroll/payslips/:id', async (req, res) => {
  const a = requirePerm(req, 'payroll.manage');
  const b = parse(
    z.object({
      lopOverride: z.number().min(0).max(31).multipleOf(0.5).nullable().optional(),
      bonus: z.number().min(0).max(10_000_000).optional(),
      otherDeduction: z.number().min(0).max(10_000_000).optional(),
      note: z.string().max(300).optional(),
    }),
    req.body,
  );
  const slip = await Payslip.findOne({ _id: req.params.id, orgId: a.orgId });
  if (!slip) throw notFound('Payslip not found');
  if (slip.status === 'finalised') throw badRequest('This month is finalised and can no longer change');
  slip.set(b);
  const sal = await Salary.findOne({ orgId: a.orgId, personId: slip.personId }, { pf: 1 }).lean();
  recalcSlip(slip, sal?.pf ?? true);
  if ((slip.net ?? 0) < 0) throw badRequest('Deductions are more than the pay for this month');
  await slip.save();
  await refreshTotals(slip.runId);
  await audit(a, 'payroll.payslip_adjusted', `${slip.name} ${slip.month}`, b);
  res.json({ payslip: slip });
});

payrollRouter.post('/payroll/runs/:month/finalise', async (req, res) => {
  const a = requirePerm(req, 'payroll.manage');
  const month = monthParam(req.params.month);
  const run = await PayrollRun.findOne({ orgId: a.orgId, month });
  if (!run) throw notFound('No payroll for this month yet');
  if (run.status === 'finalised') throw badRequest('Already finalised');
  // Rebuild once more so the finalised numbers use the latest attendance and salaries.
  await buildRun(a.orgId, month, a.name);
  run.set({ status: 'finalised', finalisedAt: new Date(), finalisedByName: a.name });
  await run.save();
  await Payslip.updateMany({ runId: run._id }, { status: 'finalised' });
  await refreshTotals(run._id);
  const slips = await Payslip.find({ runId: run._id }, { personId: 1 }).lean();
  const users = new Map((await Membership.find({ orgId: a.orgId, personId: { $in: slips.map((s) => s.personId) } }, { personId: 1, userId: 1, role: 1 }).lean()).map((m) => [String(m.personId), m]));
  const label = new Date(`${month}-01T00:00:00Z`).toLocaleString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  for (const s of slips) {
    const m = users.get(String(s.personId));
    if (m) await notifyUser(a.orgId, m.userId, `Your payslip for ${label} is ready`, 'Open it to see your pay and deductions.', `${['company_admin', 'hr', 'it'].includes(m.role) ? '/company' : '/employee'}/payslips`, { email: true, kind: 'payslip' });
  }
  await audit(a, 'payroll.finalised', month, { people: slips.length });
  res.json({ run: await PayrollRun.findById(run._id).lean() });
});

// ---------------- Payslips ----------------

/** One payslip in full: the person's own (finalised only), or any for admin and HR. */
payrollRouter.get('/payroll/payslips/:id', async (req, res) => {
  const a = requirePerm(req, 'payroll.self', 'payroll.manage');
  const slip = await Payslip.findOne({ _id: req.params.id, orgId: a.orgId }).lean();
  if (!slip) throw notFound('Payslip not found');
  const manager = a.perms.has('payroll.manage');
  if (!manager && (String(slip.personId) !== String(a.personId) || slip.status !== 'finalised')) throw notFound('Payslip not found');
  res.json({ payslip: slip });
});

payrollRouter.get('/payroll/my', async (req, res) => {
  const a = requirePerm(req, 'payroll.self');
  if (!a.personId) return res.json({ payslips: [] });
  const payslips = await Payslip.find({ orgId: a.orgId, personId: a.personId, status: 'finalised' }, { month: 1, gross: 1, totalDeductions: 1, net: 1, paidDays: 1, daysInMonth: 1 }).sort({ month: -1 }).limit(36).lean();
  res.json({ payslips });
});

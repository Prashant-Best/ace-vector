import { Schema, model } from 'mongoose';

const id = Schema.Types.ObjectId;

/** One person's pay: annual CTC plus the two settings that change deductions. Only admin and HR can see it. */
const salarySchema = new Schema(
  {
    orgId: { type: id, required: true },
    personId: { type: id, ref: 'Person', required: true },
    ctcAnnual: { type: Number, required: true },
    /** Professional Tax state code (KA, MH, TG, TN, WB, GJ…); empty = no PT. */
    ptState: { type: String, default: '' },
    /** Provident Fund applies (12% of basic, capped). */
    pf: { type: Boolean, default: true },
    effectiveFrom: String,
    updatedByName: String,
  },
  { timestamps: true },
);
salarySchema.index({ orgId: 1, personId: 1 }, { unique: true });
export const Salary = model('Salary', salarySchema);

/** One month's payroll for a company. Draft until HR finalises it; then payslips are locked and shared. */
const payrollRunSchema = new Schema(
  {
    orgId: { type: id, required: true },
    month: { type: String, required: true }, // YYYY-MM
    status: { type: String, enum: ['draft', 'finalised'], default: 'draft' },
    createdByName: String,
    finalisedAt: Date,
    finalisedByName: String,
    totals: {
      people: Number,
      gross: Number,
      deductions: Number,
      net: Number,
      employerCost: Number,
      lopDays: Number,
    },
    /** People who should be paid this month but have no salary set. */
    missingSalary: [{ personId: id, name: String, _id: false }],
  },
  { timestamps: true },
);
payrollRunSchema.index({ orgId: 1, month: 1 }, { unique: true });
export const PayrollRun = model('PayrollRun', payrollRunSchema);

const line = { code: String, label: String, amount: Number, _id: false };

const payslipSchema = new Schema(
  {
    orgId: { type: id, required: true },
    runId: { type: id, ref: 'PayrollRun', required: true, index: true },
    month: { type: String, required: true },
    personId: { type: id, ref: 'Person', required: true },
    status: { type: String, enum: ['draft', 'finalised'], default: 'draft' },
    // Copied at the time of the run, so an old payslip never changes when someone moves team.
    name: String,
    employeeCode: String,
    designation: String,
    department: String,
    location: String,
    ctcAnnual: Number,
    ptState: String,
    daysInMonth: Number,
    /** Days not employed this month (joined late or left early). */
    notEmployedDays: Number,
    /** Unpaid days found in attendance and unpaid leave. */
    lopFromAttendance: Number,
    /** HR's override of unpaid days, when set. */
    lopOverride: { type: Number, default: null },
    lopDays: Number,
    paidDays: Number,
    bonus: { type: Number, default: 0 },
    otherDeduction: { type: Number, default: 0 },
    note: String,
    earnings: [line],
    deductions: [line],
    employer: [line],
    gross: Number,
    totalDeductions: Number,
    net: Number,
    employerCost: Number,
  },
  { timestamps: true },
);
payslipSchema.index({ orgId: 1, month: 1, personId: 1 }, { unique: true });
payslipSchema.index({ orgId: 1, personId: 1, month: -1 });
export const Payslip = model('Payslip', payslipSchema);

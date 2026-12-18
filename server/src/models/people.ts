import { Schema, model } from 'mongoose';

const id = Schema.Types.ObjectId;

/**
 * One record per person across their whole lifecycle:
 * candidate -> new joiner -> employee -> alumni. Data never gets copied between modules.
 */
const personSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    userId: { type: id, ref: 'User' },
    name: { type: String, required: true },
    email: { type: String, required: true, lowercase: true },
    phone: String,
    status: { type: String, enum: ['candidate', 'joiner', 'employee', 'alumni'], required: true, index: true },
    employeeCode: String,
    departmentId: { type: id, ref: 'Department' },
    designation: String,
    managerId: { type: id, ref: 'Person', index: true },
    location: String,
    joiningDate: String,
    exitDate: String,
    skills: [String],
    sample: { type: Boolean, default: false },
  },
  { timestamps: true },
);
personSchema.index({ orgId: 1, email: 1 }, { unique: true });
personSchema.index({ orgId: 1, name: 'text', email: 'text', designation: 'text' });
export const Person = model('Person', personSchema);

const attendanceSchema = new Schema({
  orgId: { type: id, required: true },
  personId: { type: id, ref: 'Person', required: true },
  date: { type: String, required: true },
  checkIn: Date,
  checkOut: Date,
  status: { type: String, enum: ['present', 'late', 'half_day', 'on_leave', 'absent', 'holiday'], required: true },
  source: { type: String, enum: ['web', 'leave', 'system'], default: 'web' },
});
attendanceSchema.index({ orgId: 1, personId: 1, date: 1 }, { unique: true });
attendanceSchema.index({ orgId: 1, date: 1 });
export const Attendance = model('Attendance', attendanceSchema);

const leaveTypeSchema = new Schema({
  orgId: { type: id, required: true, index: true },
  name: { type: String, required: true },
  code: { type: String, required: true },
  daysPerYear: { type: Number, default: null },
  color: String,
});
export const LeaveType = model('LeaveType', leaveTypeSchema);

const leaveBalanceSchema = new Schema({
  orgId: { type: id, required: true },
  personId: { type: id, ref: 'Person', required: true },
  typeId: { type: id, ref: 'LeaveType', required: true },
  year: { type: Number, required: true },
  allowed: { type: Number, default: null },
  used: { type: Number, default: 0 },
});
leaveBalanceSchema.index({ orgId: 1, personId: 1, typeId: 1, year: 1 }, { unique: true });
export const LeaveBalance = model('LeaveBalance', leaveBalanceSchema);

const leaveRequestSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    personId: { type: id, ref: 'Person', required: true, index: true },
    typeId: { type: id, ref: 'LeaveType', required: true },
    from: { type: String, required: true },
    to: { type: String, required: true },
    days: { type: Number, required: true },
    reason: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending', index: true },
    approverPersonId: { type: id, ref: 'Person', index: true },
    escalatedToHr: { type: Boolean, default: false },
    decidedByUserId: { type: id, ref: 'User' },
    decidedAt: Date,
    note: String,
  },
  { timestamps: true },
);
export const LeaveRequest = model('LeaveRequest', leaveRequestSchema);

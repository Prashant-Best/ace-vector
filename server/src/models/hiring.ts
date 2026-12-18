import { Schema, model } from 'mongoose';

const id = Schema.Types.ObjectId;

export const DEFAULT_STAGES = ['applied', 'screening', 'shortlisted', 'hr_interview', 'tech_interview', 'selected', 'offer_sent', 'offer_accepted', 'rejected'];

const jobSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    title: { type: String, required: true },
    departmentId: { type: id, ref: 'Department' },
    location: String,
    employmentType: { type: String, default: 'Full-time' },
    description: String,
    mustHave: [String],
    niceToHave: [String],
    minYears: { type: Number, default: 0 },
    stages: { type: [String], default: DEFAULT_STAGES },
    status: { type: String, enum: ['open', 'closed'], default: 'open' },
    hiringManagerPersonId: { type: id, ref: 'Person' },
  },
  { timestamps: true },
);
export const Job = model('Job', jobSchema);

const applicationSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    jobId: { type: id, ref: 'Job', required: true, index: true },
    personId: { type: id, ref: 'Person', required: true, index: true },
    stage: { type: String, default: 'applied', index: true },
    resumeText: String,
    parsed: {
      skills: [String],
      years: Number,
      noticeDays: Number,
      education: String,
    },
    score: {
      total: Number,
      scorer: String,
      passedFilters: Boolean,
      breakdown: [{ criterion: String, points: Number, max: Number, evidence: String, _id: false }],
      ml: { probability: Number, source: { type: String, enum: ['starter', 'company'] }, version: String },
    },
    history: [{ stage: String, at: Date, byName: String, note: String, _id: false }],
    offer: {
      ctcInr: Number,
      joiningDate: String,
      designation: String,
      status: { type: String, enum: ['sent', 'accepted', 'declined'] },
      sentAt: Date,
      sentByName: String,
      respondedAt: Date,
    },
  },
  { timestamps: true },
);
applicationSchema.index({ jobId: 1, personId: 1 }, { unique: true });
export const Application = model('Application', applicationSchema);

/** Created by the onboarding automation when an offer is accepted. */
const joiningPlanSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    personId: { type: id, ref: 'Person', required: true, unique: true },
    joiningDate: String,
    status: { type: String, enum: ['active', 'completed'], default: 'active' },
    tasks: [
      {
        key: String,
        title: String,
        detail: String,
        owner: { type: String, enum: ['joiner', 'hr', 'it', 'manager'] },
        dueDate: String,
        status: { type: String, enum: ['todo', 'done'], default: 'todo' },
        doneAt: Date,
        doneByName: String,
        fileName: String,
        _id: false,
      },
    ],
  },
  { timestamps: true },
);
export const JoiningPlan = model('JoiningPlan', joiningPlanSchema);

/** The original CV file a candidate uploaded. Unclaimed uploads are removed after a day. */
const resumeFileSchema = new Schema(
  {
    orgId: { type: id, required: true, index: true },
    applicationId: { type: id, ref: 'Application', index: true },
    fileName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: Number,
    data: { type: Buffer, required: true },
    expiresAt: { type: Date },
  },
  { timestamps: true },
);
resumeFileSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const ResumeFile = model('ResumeFile', resumeFileSchema);

/** A company's own shortlist model, trained from its HR decisions (see services/shortlist.ts). */
const shortlistModelSchema = new Schema(
  {
    orgId: { type: id, required: true, unique: true },
    version: Number,
    weights: [Number],
    bias: Number,
    mean: [Number],
    std: [Number],
    trainedOn: Number,
    shortlisted: Number,
    rejected: Number,
    accuracy: Number,
    rulesAccuracy: Number,
    testedOn: Number,
    trainMs: Number,
    trainedAt: Date,
    trainedBy: String,
  },
  { timestamps: true },
);
export const ShortlistModel = model('ShortlistModel', shortlistModelSchema);

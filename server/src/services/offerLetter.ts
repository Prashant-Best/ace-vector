import PDFDocument from 'pdfkit';
import type { Types } from 'mongoose';
import { Department } from '../models/core.js';
import { Application, Job } from '../models/hiring.js';
import { Person } from '../models/people.js';
import { breakup } from './payroll.js';
import { appLink, esc, layout, orgName, queueEmail } from './email.js';

// The PDF uses the built-in Helvetica font, which has no ₹ sign, so amounts read "INR 15,00,000".
const inr = (n: number) => 'INR ' + Math.round(n).toLocaleString('en-IN');
const longDate = (d: string | Date) =>
  new Date(typeof d === 'string' && d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

interface OfferFacts {
  company: string;
  name: string;
  designation: string;
  department?: string;
  location?: string;
  ctcInr: number;
  joiningDate: string;
  sentAt: Date;
  hrName: string;
  reference: string;
}

/** Builds the offer letter as a one-page PDF and returns it as a Buffer. */
export function offerLetterPdf(f: OfferFacts): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 56,
      info: { Title: `Offer letter - ${f.name}`, Author: f.company },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const ink = '#14181b';
    const grey = '#5b636a';
    const b = breakup(f.ctcInr);

    doc.rect(0, 0, doc.page.width, 6).fill('#10b981');
    doc.fillColor(ink).font('Helvetica-Bold').fontSize(18).text(f.company, 56, 50);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(grey)
      .text(`Ref: ${f.reference}   ·   ${longDate(f.sentAt)}`, {
        align: 'left',
      });
    doc.moveDown(2);

    doc.fillColor(ink).font('Helvetica-Bold').fontSize(14).text('Offer of employment');
    doc.moveDown(0.8);
    doc.font('Helvetica').fontSize(10.5).fillColor(ink);
    doc.text(`Dear ${f.name},`);
    doc.moveDown(0.6);
    doc.text(
      `We are pleased to offer you the position of ${f.designation}${f.department ? ` in our ${f.department} team` : ''} at ${f.company}${f.location ? `, based in ${f.location}` : ''}. ` +
        `We were impressed by you during the hiring process and are excited about what you will bring to the team.`,
      { lineGap: 2 },
    );
    doc.moveDown(0.8);

    const row = (k: string, v: string, bold = false) => {
      const y = doc.y;
      doc.font('Helvetica').fillColor(grey).text(k, 56, y, { width: 220 });
      doc
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fillColor(ink)
        .text(v, 290, y, { width: 250, align: 'right' });
      doc.moveDown(0.35);
    };
    doc.font('Helvetica-Bold').fillColor(ink).text('Key terms', 56, doc.y);
    doc.moveDown(0.4);
    row('Designation', f.designation);
    row('Date of joining', longDate(f.joiningDate));
    row('Annual cost to company (CTC)', inr(f.ctcInr), true);
    doc.moveDown(0.5);

    doc.font('Helvetica-Bold').fillColor(ink).text('Monthly salary breakup', 56, doc.y);
    doc.moveDown(0.4);
    row('Basic', inr(b.basic));
    row('House rent allowance', inr(b.hra));
    row('Special allowance', inr(b.special));
    row('Gross monthly salary', inr(b.gross), true);
    row("Employer's Provident Fund contribution", inr(b.employerPf));
    if (b.esi) row("Employer's ESI contribution", inr(b.employerEsi));
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(grey)
      .text('Statutory deductions (PF, ESI, Professional Tax and income tax) apply as per law. Salary is paid on the last working day of each month.', 56, doc.y, { width: 484, lineGap: 1.5 });
    doc.moveDown(1);

    doc.fontSize(10.5).fillColor(ink).font('Helvetica-Bold').text('Terms', 56, doc.y);
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(10).fillColor(ink);
    for (const t of [
      'This offer depends on satisfactory background and document checks.',
      'You will be on probation for the first six months, with a notice period of 30 days during probation and 60 days after it.',
      'Your detailed terms, policies and code of conduct will be shared in your joining plan.',
      'Please accept this offer within 7 days. After that, it may lapse.',
    ]) {
      const y = doc.y;
      doc.text('•', 58, y);
      doc.text(t, 70, y, { width: 470, lineGap: 2 });
    }
    doc.moveDown(1);

    doc.fontSize(10.5).text('To accept, sign in to your candidate portal and press Accept on this offer.', 56, doc.y, { lineGap: 2 });
    doc.moveDown(1.6);
    doc.text('Warm regards,');
    doc.moveDown(0.3);
    doc.font('Helvetica-Bold').text(f.hrName);
    doc.font('Helvetica').fillColor(grey).text(`Human Resources, ${f.company}`);

    doc
      .fontSize(8)
      .fillColor(grey)
      .text('This letter was issued electronically and is valid without a signature.', 56, doc.page.height - 80, { width: 484, align: 'center' });
    doc.end();
  });
}

/** The offer letter PDF for an application, with the facts needed to email it. Null when there is no offer. */
export async function offerLetterFor(orgId: Types.ObjectId, applicationId: Types.ObjectId | string, personId?: Types.ObjectId | null) {
  const app = await Application.findOne({
    _id: applicationId,
    orgId,
    ...(personId ? { personId } : {}),
  }).lean();
  if (!app?.offer?.ctcInr || !app.offer.joiningDate) return null;
  const [person, job, company] = await Promise.all([
    Person.findById(app.personId, { name: 1, email: 1 }).lean(),
    Job.findById(app.jobId, { title: 1, departmentId: 1, location: 1 }).lean(),
    orgName(orgId),
  ]);
  if (!person) return null;
  const dept = job?.departmentId ? (await Department.findById(job.departmentId, { name: 1 }).lean())?.name : undefined;
  const designation = app.offer.designation || job?.title || 'the role';
  const pdf = await offerLetterPdf({
    company,
    name: person.name,
    designation,
    department: dept,
    location: job?.location ?? undefined,
    ctcInr: app.offer.ctcInr,
    joiningDate: app.offer.joiningDate,
    sentAt: app.offer.sentAt ?? new Date(),
    hrName: app.offer.sentByName ?? 'Human Resources',
    reference: `OFR-${String(app._id).slice(-6).toUpperCase()}`,
  });
  return {
    app,
    person,
    company,
    designation,
    pdf,
    filename: `Offer letter - ${person.name}.pdf`,
  };
}

/** Emails the offer letter (PDF attached) to the candidate. Returns the email log entry. */
export async function sendOfferEmail(orgId: Types.ObjectId, applicationId: Types.ObjectId | string) {
  const o = await offerLetterFor(orgId, applicationId);
  if (!o?.person.email) return null;
  const { app, person, company, designation, pdf } = o;
  if (!app.offer?.ctcInr || !app.offer.joiningDate) return null;
  const html = layout({
    orgName: company,
    heading: `Your offer from ${company}`,
    paragraphs: [
      `Hi ${esc(person.name.split(' ')[0])},`,
      `Congratulations! We are happy to offer you the role of <b>${esc(designation)}</b>, with an annual CTC of <b>₹${app.offer.ctcInr.toLocaleString('en-IN')}</b> and joining on <b>${esc(longDate(app.offer.joiningDate))}</b>.`,
      'Your offer letter is attached as a PDF. To accept or decline it, sign in to your candidate portal.',
    ],
    button: {
      label: 'View and accept your offer',
      href: appLink('/candidate'),
    },
    footnote: 'Please respond within 7 days.',
  });
  return queueEmail({
    orgId,
    to: person.email,
    toName: person.name,
    subject: `Offer letter: ${designation} at ${company}`,
    html,
    kind: 'offer_letter',
    attachments: [{ name: o.filename, content: pdf.toString('base64') }],
  });
}

/** Sample HR policies for the demo company. The assistant answers only from these. */
export const POLICIES: { title: string; audience: 'everyone' | 'managers' | 'hr'; sections: { heading: string; text: string }[] }[] = [
  {
    title: 'Leave Policy',
    audience: 'everyone',
    sections: [
      { heading: 'Leave types and entitlement', text: 'Every full-time employee gets 12 days of Casual Leave, 10 days of Sick Leave and 15 days of Earned Leave each calendar year. Unpaid leave can be taken with manager approval when other balances are used up. Balances reset on 1 January.' },
      { heading: 'Applying for leave', text: 'Apply for leave in Ace Vector under Leave. Your request goes to your reporting manager. Apply at least 3 working days in advance for casual leave and 2 weeks in advance for earned leave of more than 3 days. If your manager does not respond within 48 hours, the request is sent to HR.' },
      { heading: 'Sick leave', text: 'Sick leave can be applied on the same day or after returning. For sick leave of more than 2 consecutive days, upload a medical certificate. Sick leave cannot be carried forward.' },
      { heading: 'Carry forward and encashment', text: 'Up to 10 unused Earned Leave days are carried forward to the next year. Casual leave lapses at year end. Earned leave above the carry-forward limit is encashed at basic salary in the January payroll.' },
      { heading: 'Weekends and holidays', text: 'Weekends and company holidays that fall inside a leave period are not counted as leave days. The holiday calendar is published in December for the next year.' },
      { heading: 'Maternity and paternity leave', text: 'Maternity leave is 26 weeks with full pay as per the Maternity Benefit Act. Paternity leave is 10 working days, to be taken within 3 months of the child\'s birth or adoption.' },
    ],
  },
  {
    title: 'Attendance and Working Hours',
    audience: 'everyone',
    sections: [
      { heading: 'Working hours', text: 'Office hours are 9:30 AM to 6:30 PM, Monday to Friday, with a one-hour lunch break. Check in on Ace Vector when you start work, and check out when you finish.' },
      { heading: 'Late arrival', text: 'A check-in after 9:45 AM (15 minutes grace) is marked Late. Three late marks in a month count as half a day of casual leave, unless your manager excuses them.' },
      { heading: 'Half day', text: 'If you work fewer than 4 hours in a day, the day is marked as a Half day.' },
      { heading: 'Work from home', text: 'Employees can work from home up to 2 days a week with manager approval. Check in on Ace Vector the same way when working from home.' },
      { heading: 'Attendance correction', text: 'If you forgot to check in or out, ask your manager to correct the day within 7 days. Corrections after 7 days need HR approval.' },
    ],
  },
  {
    title: 'Employee Handbook',
    audience: 'everyone',
    sections: [
      { heading: 'Code of conduct', text: 'Treat colleagues, customers and partners with respect. Harassment, discrimination and bullying are not tolerated. Conflicts of interest must be declared to HR.' },
      { heading: 'Prevention of sexual harassment (POSH)', text: 'Complaints of sexual harassment can be raised with the Internal Committee at ic@acevector.demo. Complaints are handled confidentially within 90 days as required by the POSH Act, 2013.' },
      { heading: 'Laptop and IT security', text: 'Company laptops are for work use. Do not install unapproved software, share passwords or store company data on personal devices. Report a lost laptop to IT within 24 hours.' },
      { heading: 'Dress code', text: 'Business casual from Monday to Thursday, casual on Fridays. Formal dress for client meetings.' },
      { heading: 'Notice period and resignation', text: 'The notice period is 30 days during probation and 60 days after confirmation. Resign through your manager and HR. Unused earned leave may be adjusted against the notice period with manager approval.' },
      { heading: 'Probation', text: 'New employees are on probation for 6 months. Confirmation depends on a probation review by the manager.' },
    ],
  },
  {
    title: 'New Joiner Guide',
    audience: 'everyone',
    sections: [
      { heading: 'Before your first day', text: 'Upload your ID proof (PAN and masked Aadhaar), education certificates and bank details in your joining plan at least 5 days before joining. HR verifies documents within 2 working days.' },
      { heading: 'Laptop and accounts', text: 'IT prepares your laptop and creates your email and app accounts before your first day. You collect the laptop from the IT desk at 10 AM on day one.' },
      { heading: 'First day', text: 'Report at 9:30 AM to reception. Your manager introduces your onboarding buddy and shares your first-week plan. Induction with HR is at 11 AM.' },
      { heading: 'Salary and payslips', text: 'Salary is paid on the last working day of each month. Payslips are available in Ace Vector. Joiners who start after the 20th are paid for that month in the next month\'s payroll.' },
    ],
  },
  {
    title: 'Travel and Expense Policy',
    audience: 'everyone',
    sections: [
      { heading: 'Booking travel', text: 'Business travel needs manager approval before booking. Book economy class for flights under 6 hours. Hotel limit is ₹6,000 per night in metro cities and ₹4,000 elsewhere.' },
      { heading: 'Claiming expenses', text: 'Submit expense claims with receipts within 30 days of the trip. Daily allowance is ₹1,200 for meals in metro cities. Claims are reimbursed in the next payroll.' },
    ],
  },
  {
    title: 'Manager Guide',
    audience: 'managers',
    sections: [
      { heading: 'Approving leave', text: 'Respond to leave requests within 48 hours, or they move to HR. Check team coverage on the attendance screen before approving leave during release weeks.' },
      { heading: 'Probation reviews', text: 'Complete the probation review 2 weeks before the probation end date. Options are confirm, extend by up to 3 months, or not confirm with HR involvement.' },
      { heading: 'Hiring for your team', text: 'Raise hiring requests with HR. You will see applications for jobs where you are the hiring manager and give interview feedback in Ace Vector.' },
    ],
  },
  {
    title: 'Compensation Guidelines (HR only)',
    audience: 'hr',
    sections: [
      { heading: 'Annual increment cycle', text: 'Increments are effective 1 April. The budget for this year is 9% of payroll, distributed by performance rating: Outstanding 14-18%, Exceeds 10-13%, Meets 6-9%, Below 0-3%.' },
      { heading: 'Offer bands', text: 'Offers must stay within the salary band for the designation. Offers above the band midpoint need approval from the HR head and the department head.' },
    ],
  },
];

import type { Role } from '../models/core.js';

/** Permission catalogue. Scope words: self < team < all. */
export const PERMS = [
  'people.read.basic', // directory: name, title, department
  'people.read.team',
  'people.read.all',
  'people.write',
  'attendance.self',
  'attendance.read.team',
  'attendance.read.all',
  'leave.self',
  'leave.approve.team',
  'leave.approve.all',
  'hiring.read',
  'hiring.write',
  'onboarding.read',
  'onboarding.hr',
  'onboarding.it',
  'joining.self',
  'candidate.self',
  'automation.read',
  'automation.manage',
  'cost.read',
  'assistant.use',
  'policy.manage',
  'audit.read',
  'assets.self', // see my own devices
  'assets.read',
  'assets.manage',
  'helpdesk.self', // raise and follow my own tickets
  'helpdesk.handle', // answer tickets for my team (IT or HR)
  'payroll.self', // see my own payslips
  'payroll.manage', // set salaries and run payroll (admin and HR only)
] as const;
export type Perm = (typeof PERMS)[number];

const employeeBase: Perm[] = ['people.read.basic', 'attendance.self', 'leave.self', 'assistant.use', 'assets.self', 'helpdesk.self', 'payroll.self'];

export const ROLE_PERMS: Record<Role, Perm[]> = {
  company_admin: [...PERMS],
  hr: [
    ...employeeBase,
    'people.read.team', 'people.read.all', 'people.write', 'attendance.read.team', 'attendance.read.all',
    'leave.approve.team', 'leave.approve.all', 'hiring.read', 'hiring.write', 'onboarding.read', 'onboarding.hr',
    'onboarding.it', 'automation.read', 'cost.read', 'policy.manage', 'audit.read', 'assets.read', 'helpdesk.handle', 'payroll.manage',
  ],
  it: [...employeeBase, 'onboarding.read', 'onboarding.it', 'assets.read', 'assets.manage', 'helpdesk.handle', 'automation.read'],
  manager: [...employeeBase, 'people.read.team', 'attendance.read.team', 'leave.approve.team', 'hiring.read'],
  employee: employeeBase,
  new_joiner: ['joining.self', 'assistant.use', 'people.read.basic', 'assets.self', 'helpdesk.self'],
  candidate: ['candidate.self'],
};

export const ROLE_LABEL: Record<Role, string> = {
  company_admin: 'Company admin',
  hr: 'HR',
  it: 'IT',
  manager: 'Manager',
  employee: 'Employee',
  new_joiner: 'New joiner',
  candidate: 'Candidate',
};

/** Which workspace a role lands in after sign-in. The server decides; the landing page choice is only a hint. */
export function portalFor(role: Role | null, isPlatformAdmin: boolean): string {
  if (!role) return isPlatformAdmin ? '/platform' : '/no-access';
  switch (role) {
    case 'company_admin':
    case 'hr':
    case 'it':
      return '/company';
    case 'manager':
    case 'employee':
      return '/employee';
    case 'new_joiner':
      return '/joining';
    case 'candidate':
      return '/candidate';
  }
}

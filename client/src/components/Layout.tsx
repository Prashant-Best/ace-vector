import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell, Bot, Banknote, FileText, Mail, Briefcase, Building2, CalendarCheck, CalendarDays, CheckCheck, ClipboardList, Gauge, Home, LifeBuoy, Laptop, IndianRupee, LogOut, Menu, Network, ScrollText, ShieldCheck, Sparkles, UserPlus, Users, Workflow, X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { ago, api } from '../lib/api';
import { useAuthActions, useSession, type Role } from '../lib/auth';
import { Avatar, ThemeSwitch, cx } from './ui';
import { Logo } from './Logo';

interface Item { to: string; label: string; icon: ReactNode; roles?: Role[]; end?: boolean }

const I = 17;
const NAV: Record<string, Item[]> = {
  '/company': [
    { to: '/company', label: 'Home', icon: <Home size={I} />, end: true },
    { to: '/company/people', label: 'People', icon: <Users size={I} /> },
    { to: '/company/org-chart', label: 'Org chart', icon: <Network size={I} />, roles: ['company_admin', 'hr'] },
    { to: '/company/attendance', label: 'Attendance', icon: <CalendarCheck size={I} />, roles: ['company_admin', 'hr'] },
    { to: '/company/leave', label: 'Leave', icon: <CalendarDays size={I} />, roles: ['company_admin', 'hr'] },
    { to: '/company/hiring', label: 'Hiring', icon: <Briefcase size={I} />, roles: ['company_admin', 'hr'] },
    { to: '/company/onboarding', label: 'Onboarding', icon: <UserPlus size={I} /> },
    { to: '/company/helpdesk', label: 'Helpdesk', icon: <LifeBuoy size={I} /> },
    { to: '/company/assets', label: 'Assets', icon: <Laptop size={I} /> },
    { to: '/company/automations', label: 'Automations', icon: <Workflow size={I} />, roles: ['company_admin', 'hr', 'it'] },
    { to: '/company/payroll', label: 'Payroll', icon: <Banknote size={I} />, roles: ['company_admin', 'hr'] },
    { to: '/company/payslips', label: 'My payslips', icon: <FileText size={I} /> },
    { to: '/company/costs', label: 'Costs', icon: <IndianRupee size={I} />, roles: ['company_admin', 'hr'] },
    { to: '/company/assistant', label: 'HR assistant', icon: <Sparkles size={I} /> },
    { to: '/company/email', label: 'Email', icon: <Mail size={I} />, roles: ['company_admin', 'hr'] },
    { to: '/company/audit', label: 'Audit log', icon: <ScrollText size={I} />, roles: ['company_admin', 'hr'] },
  ],
  '/employee': [
    { to: '/employee', label: 'Home', icon: <Home size={I} />, end: true },
    { to: '/employee/approvals', label: 'Approvals', icon: <CheckCheck size={I} />, roles: ['manager'] },
    { to: '/employee/team', label: 'My team', icon: <Users size={I} />, roles: ['manager'] },
    { to: '/employee/hiring', label: 'Hiring', icon: <Briefcase size={I} />, roles: ['manager'] },
    { to: '/employee/leave', label: 'Leave', icon: <CalendarDays size={I} /> },
    { to: '/employee/attendance', label: 'Attendance', icon: <CalendarCheck size={I} /> },
    { to: '/employee/directory', label: 'Directory', icon: <Network size={I} /> },
    { to: '/employee/payslips', label: 'Payslips', icon: <FileText size={I} /> },
    { to: '/employee/help', label: 'Help', icon: <LifeBuoy size={I} /> },
    { to: '/employee/assistant', label: 'HR assistant', icon: <Sparkles size={I} /> },
  ],
  '/joining': [
    { to: '/joining', label: 'Joining plan', icon: <ClipboardList size={I} />, end: true },
    { to: '/joining/help', label: 'Help', icon: <LifeBuoy size={I} /> },
    { to: '/joining/assistant', label: 'Ask HR', icon: <Bot size={I} /> },
  ],
  '/candidate': [
    { to: '/candidate', label: 'My applications', icon: <Briefcase size={I} />, end: true },
    { to: '/careers/demo-co', label: 'Open jobs', icon: <Building2 size={I} /> },
  ],
  '/platform': [
    { to: '/platform', label: 'Companies', icon: <Building2 size={I} />, end: true },
    { to: '/platform/costs', label: 'Costs & margin', icon: <Gauge size={I} /> },
  ],
};

export function Layout({ portal }: { portal: string }) {
  const { data: s } = useSession();
  const [open, setOpen] = useState(false);
  const items = (NAV[portal] ?? []).filter((i) => !i.roles || (s?.role && i.roles.includes(s.role)));
  const workspace = portal === '/platform' ? 'Platform console' : s?.organizations.find((o) => o.id === s.activeOrgId)?.name;

  const nav = (
    <nav className="flex flex-col gap-0.5 px-3">
      {items.map((i) => (
        <NavLink
          key={i.to}
          to={i.to}
          end={i.end}
          onClick={() => setOpen(false)}
          className={({ isActive }) =>
            cx('flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] transition-colors', isActive ? 'bg-primary/15 font-medium text-white ring-1 ring-inset ring-primary/25' : 'text-white/60 hover:bg-white/5 hover:text-white')
          }
        >
          {i.icon}
          {i.label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <div className="min-h-dvh lg:pl-60">
      {/* Sidebar */}
      <aside className={cx('fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-white/5 bg-panel py-4 transition-transform lg:translate-x-0', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className="mb-5 flex items-center justify-between px-5">
          <Link to="/" className="text-white">
            <Logo dark />
          </Link>
          <button className="rounded-md p-1 text-white/60 lg:hidden" onClick={() => setOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <div className="mx-5 mb-4 rounded-lg bg-white/5 px-3 py-2">
          <div className="truncate text-[13px] font-medium text-white">{workspace}</div>
          <div className="text-xs text-white/55">{s?.roleLabel}</div>
        </div>
        {nav}
        <div className="mt-auto px-5 text-[11px] leading-relaxed text-white/40">
          <ShieldCheck size={13} className="mb-1 inline" /> Every request is checked on the server for your company and role.
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/50 lg:hidden" onClick={() => setOpen(false)} />}

      {/* Top bar */}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-zinc-200/70 bg-canvas/85 px-4 backdrop-blur lg:px-8">
        <button className="rounded-md p-1.5 text-zinc-600 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
          <Menu size={20} />
        </button>
        <div className="flex-1" />
        <ThemeSwitch className="hidden sm:inline-flex" />
        {s?.activeOrgId && <Notifications />}
        <UserMenu />
      </header>

      <main className="mx-auto max-w-[1240px] px-4 py-7 lg:px-8">
        <Outlet />
      </main>
    </div>
  );
}

function Notifications() {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ items: { _id: string; title: string; body?: string; link?: string; readAt?: string; createdAt: string }[]; unread: number }>('/notifications'),
    refetchInterval: 15_000,
  });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }) });
  const nav = useNavigate();
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="relative rounded-lg p-2 text-zinc-600 hover:bg-zinc-200/60" aria-label={`Notifications${data?.unread ? `, ${data.unread} unread` : ''}`}>
        <Bell size={18} />
        {!!data?.unread && <span className="tabular absolute top-1 right-1 grid h-4 min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">{data.unread}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="rise absolute right-0 z-50 mt-2 w-[22rem] overflow-hidden rounded-xl border border-zinc-200 bg-surface shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-2.5">
              <span className="text-sm font-semibold">Notifications</span>
              {!!data?.unread && (
                <button className="text-xs text-brand-600 hover:underline" onClick={() => readAll.mutate()}>
                  Mark all read
                </button>
              )}
            </div>
            <div className="max-h-96 overflow-y-auto">
              {!data?.items.length && <div className="px-4 py-8 text-center text-sm text-zinc-500">Nothing yet</div>}
              {data?.items.map((n) => (
                <button
                  key={n._id}
                  onClick={() => {
                    setOpen(false);
                    if (n.link) nav(n.link);
                  }}
                  className={cx('block w-full border-b border-zinc-50 px-4 py-3 text-left hover:bg-zinc-50', !n.readAt && 'bg-brand-50/40')}
                >
                  <div className="text-[13px] font-medium text-ink">{n.title}</div>
                  {n.body && <div className="mt-0.5 text-xs text-zinc-500">{n.body}</div>}
                  <div className="mt-1 text-[11px] text-zinc-400">{ago(n.createdAt)}</div>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function UserMenu() {
  const { data: s } = useSession();
  const { logout } = useAuthActions();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  if (!s?.user) return null;
  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-2 rounded-lg py-1 pr-2 pl-1 hover:bg-zinc-200/60">
        <Avatar name={s.user.name} size={30} />
        <span className="hidden text-left sm:block">
          <span className="block text-[13px] leading-tight font-medium">{s.user.name}</span>
          <span className="block text-[11px] leading-tight text-zinc-500">{s.roleLabel}</span>
        </span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="rise absolute right-0 z-50 mt-2 w-56 overflow-hidden rounded-xl border border-zinc-200 bg-surface py-1 shadow-xl">
            <div className="border-b border-zinc-100 px-4 py-2.5 text-xs text-zinc-500">{s.user.email}</div>
            <button
              className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm hover:bg-zinc-50"
              onClick={async () => {
                await logout();
                nav('/login');
              }}
            >
              <LogOut size={15} /> Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}

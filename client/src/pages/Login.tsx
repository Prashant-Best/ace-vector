import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowRight, Building2, Briefcase, Crown, Laptop, ShieldCheck, UserCheck, UserPlus, Users } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Logo } from '../components/Logo';
import { Button, ErrorNote, Field, Input, ThemeSwitch } from '../components/ui';
import { api } from '../lib/api';
import { useAuthActions, type Session } from '../lib/auth';

const ROLE_ICON: Record<string, ReactNode> = {
  platform: <Crown size={16} />,
  company_admin: <Building2 size={16} />,
  hr: <Users size={16} />,
  it: <Laptop size={16} />,
  manager: <UserCheck size={16} />,
  employee: <ShieldCheck size={16} />,
  new_joiner: <UserPlus size={16} />,
  candidate: <Briefcase size={16} />,
};
const ROLE_HINT: Record<string, string> = {
  platform: 'All companies, costs and margin',
  company_admin: 'Everything for the company',
  hr: 'Hiring, onboarding, leave, people',
  it: 'Laptops and accounts for joiners',
  manager: 'Team approvals and hiring',
  employee: 'Check in, leave, ask HR',
  new_joiner: 'Joining plan and documents',
  candidate: 'Applications and offer',
};

export default function Login() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { setSession } = useAuthActions();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const demo = useQuery({ queryKey: ['demo-accounts'], queryFn: () => api.get<{ accounts: { email: string; name: string; role: string; roleLabel: string }[] }>('/auth/demo-accounts') });

  const go = (s: Session) => {
    setSession(s);
    const next = params.get('next');
    nav(next && next.startsWith(s.portal) ? next : s.portal, { replace: true });
  };
  const login = useMutation({ mutationFn: () => api.post<Session>('/auth/login', { email, password }), onSuccess: go });
  const demoLogin = useMutation({ mutationFn: (e: string) => api.post<Session>('/auth/demo-login', { email: e }), onSuccess: go });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate();
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center justify-between">
          <Link to="/">
            <Logo />
          </Link>
          <ThemeSwitch />
        </div>
        <div className="mx-auto my-auto w-full max-w-sm py-12">
          <h1 className="text-2xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-1.5 text-sm text-zinc-500">One sign-in for everyone. We open the workspace that matches your role.</p>
          <form onSubmit={submit} className="mt-8 space-y-4">
            <Field label="Work email">
              <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
            </Field>
            <Field label="Password">
              <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <ErrorNote error={login.error} />
            <Button className="w-full" disabled={login.isPending}>
              {login.isPending ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
          <p className="mt-6 text-sm text-zinc-500">
            Looking for a job?{' '}
            <Link to="/careers/demo-co" className="font-medium text-brand-600 hover:underline">
              See open roles
            </Link>
          </p>
        </div>
      </div>

      <div className="bg-panel px-6 py-10 text-white sm:px-12 lg:py-16">
        <div className="mx-auto max-w-xl">
          <div className="text-xs font-medium tracking-wide text-brand-200 uppercase">Demo workspace</div>
          <h2 className="mt-2 text-xl font-semibold tracking-tight">Try every role in one click</h2>
          <p className="mt-1.5 text-sm text-white/60">A 300-person sample company with real data. Each account opens its own portal. Password for all: demo1234.</p>
          <ErrorNote error={demoLogin.error} />
          <div className="mt-6 grid gap-2 sm:grid-cols-2">
            {demo.data?.accounts.map((a) => (
              <button
                key={a.email}
                onClick={() => demoLogin.mutate(a.email)}
                disabled={demoLogin.isPending}
                aria-label={`Sign in as ${a.roleLabel}: ${a.name}`}
                className="group flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3.5 text-left transition-colors hover:border-white/25 hover:bg-white/[0.08]"
              >
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/10 text-brand-200">{ROLE_ICON[a.role]}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2 text-sm font-medium">
                    {a.roleLabel}
                    <ArrowRight size={14} className="opacity-0 transition-opacity group-hover:opacity-100" />
                  </span>
                  <span className="block truncate text-xs text-white/60">{a.name}</span>
                  <span className="mt-1 block text-xs text-white/45">{ROLE_HINT[a.role]}</span>
                </span>
              </button>
            ))}
          </div>
          {!demo.isLoading && !demo.data?.accounts.length && <p className="mt-6 text-sm text-white/60">Demo accounts are switched off on this server.</p>}
        </div>
      </div>
    </div>
  );
}

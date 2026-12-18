import { ArrowRight, Briefcase, CalendarCheck, CheckCircle2, IndianRupee, Sparkles, UserPlus, Users, Workflow } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Logo } from '../../components/Logo';
import { useSession } from '../../lib/auth';
import { ThemeSwitch } from '../../components/ui';

const FLOW = [
  { icon: <Briefcase size={16} />, t: 'Someone applies', d: 'Their resume is read and scored against the job, with the line that earned each point.' },
  { icon: <CheckCircle2 size={16} />, t: 'You pick, they hear', d: 'Move a candidate and they get an update. Nobody waits a week for silence.' },
  { icon: <UserPlus size={16} />, t: 'Offer accepted', d: 'A joining plan appears on its own: documents for them, a laptop for IT, a buddy from the manager.' },
  { icon: <Users size={16} />, t: 'Day one', d: 'HR activates them. Employee code, leave balances and their own portal, in one click.' },
];

const MODULES = [
  { icon: <Briefcase size={18} />, t: 'Hiring', d: 'Jobs, a careers page, a pipeline board and explainable resume scores.' },
  { icon: <UserPlus size={18} />, t: 'Onboarding', d: 'Plans that build themselves, with tasks for the joiner, HR, IT and the manager.' },
  { icon: <CalendarCheck size={18} />, t: 'Attendance & leave', d: 'Check in, late marks, leave balances and approvals that escalate if ignored.' },
  { icon: <Users size={18} />, t: 'People', d: 'One record per person, from candidate to alumni. Org chart from reporting lines.' },
  { icon: <Sparkles size={18} />, t: 'HR assistant', d: "Answers from your own policies, and only the ones each person is allowed to read." },
  { icon: <IndianRupee size={18} />, t: 'Real cost', d: 'What the system costs you this month, per employee, down to the AI tokens.' },
];

export default function Landing() {
  const { data: s } = useSession();
  const signedIn = !!s?.user;
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Logo />
        <nav className="flex items-center gap-1 text-sm">
          <ThemeSwitch className="mr-2" />
          <Link to="/careers/demo-co" className="hidden rounded-lg px-3 py-2 text-zinc-600 hover:text-ink sm:block">
            Careers demo
          </Link>
          <Link to={signedIn ? s!.portal : '/login'} className="rounded-lg bg-primary px-4 py-2 font-semibold text-on-primary hover:bg-primary-strong">
            {signedIn ? 'Open my workspace' : 'Sign in'}
          </Link>
        </nav>
      </header>

      <section className="mx-auto max-w-6xl px-5 pt-14 pb-20 md:pt-24">
        <div className="max-w-3xl">
          <div className="rise inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-surface px-3 py-1 text-xs text-zinc-600">
            <Workflow size={13} className="text-brand-600" /> 7 automations running in the demo
          </div>
          <h1 className="rise mt-6 text-[clamp(2.4rem,6vw,4.2rem)] leading-[1.02] font-semibold tracking-[-0.035em] text-ink" style={{ animationDelay: '60ms' }}>
            HR that does the busywork itself.
          </h1>
          <p className="rise mt-6 max-w-xl text-lg leading-relaxed text-zinc-600" style={{ animationDelay: '120ms' }}>
            Hiring, onboarding, attendance and leave in one place. When something happens, the next step happens too, and you can see exactly what it all costs.
          </p>
          <div className="rise mt-9 flex flex-wrap gap-3" style={{ animationDelay: '180ms' }}>
            <Link to="/login" className="group inline-flex h-12 items-center gap-2 rounded-xl bg-primary px-6 font-semibold text-on-primary hover:bg-primary-strong">
              Try the live demo <ArrowRight size={17} className="transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link to="/careers/demo-co" className="inline-flex h-12 items-center rounded-xl border border-zinc-300 bg-surface px-6 font-medium hover:bg-zinc-50">
              Apply as a candidate
            </Link>
          </div>
          <p className="mt-4 text-sm text-zinc-500">A sample company with 301 employees. Every role, one click each. No sign-up.</p>
        </div>
      </section>

      <section className="border-y border-zinc-200/70 bg-surface">
        <div className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="text-sm font-medium text-zinc-500">From application to first day, nobody chases anybody</h2>
          <ol className="mt-8 grid gap-8 md:grid-cols-4">
            {FLOW.map((f, i) => (
              <li key={f.t} className="relative">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-primary text-on-primary">{f.icon}</span>
                  {i < FLOW.length - 1 && <span className="hidden h-px flex-1 bg-zinc-200 md:block" aria-hidden />}
                </div>
                <div className="mt-4 font-semibold">{f.t}</div>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">{f.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="grid gap-12 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">Everything a 300-person company needs first</h2>
            <p className="mt-4 leading-relaxed text-zinc-600">Each person signs in at the same place and lands in their own workspace: admin, HR, IT, manager, employee, new joiner or candidate. The server checks every request against their company and role.</p>
          </div>
          <div className="grid gap-px overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-200 sm:grid-cols-2">
            {MODULES.map((m) => (
              <div key={m.t} className="bg-surface p-6">
                <span className="text-brand-600">{m.icon}</span>
                <div className="mt-3 font-semibold">{m.t}</div>
                <p className="mt-1 text-sm leading-relaxed text-zinc-600">{m.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-panel text-white">
        <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 md:grid-cols-2">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight">Know what it costs. Exactly.</h2>
            <p className="mt-4 leading-relaxed text-white/60">Every request, every byte stored and every AI answer is metered per company. Server and database bills are split by real usage, so the admin sees cost per employee, not a guess.</p>
          </div>
          <dl className="grid grid-cols-2 gap-4">
            {[
              ['₹29', 'per employee per month in the demo'],
              ['₹0', 'for repeat AI questions, answered from cache'],
              ['26.8 h', 'of HR time saved last month'],
              ['100%', 'of automation runs logged and auditable'],
            ].map(([v, l]) => (
              <div key={l} className="rounded-xl border border-white/10 p-5">
                <dt className="tabular text-3xl font-semibold">{v}</dt>
                <dd className="mt-1 text-sm text-white/60">{l}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-10 text-sm text-zinc-500">
        <Logo />
        <span>Built in-house first. Ready for other companies next.</span>
      </footer>
    </div>
  );
}

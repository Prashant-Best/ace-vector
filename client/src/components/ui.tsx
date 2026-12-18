import { Monitor, Moon, Sun, X } from 'lucide-react';
import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { initials } from '../lib/api';
import { useTheme } from '../lib/theme';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
export function Button({ variant = 'primary', size = 'md', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }) {
  return (
    <button
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-[background-color,transform,box-shadow] duration-150 active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100',
        size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm',
        variant === 'primary' && 'bg-primary text-on-primary hover:bg-primary-strong',
        variant === 'secondary' && 'border border-zinc-200 bg-surface text-ink shadow-xs hover:bg-zinc-50',
        variant === 'ghost' && 'text-zinc-600 hover:bg-zinc-100 hover:text-ink',
        variant === 'danger' && 'border border-red-200 bg-surface text-red-700 hover:bg-red-50',
        className,
      )}
    />
  );
}

export function Card({ children, className, title, action, pad = true }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode; pad?: boolean }) {
  return (
    <section className={cx('rounded-xl border border-zinc-200/80 bg-surface shadow-[0_1px_2px_rgba(16,24,40,0.04)]', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {action}
        </header>
      )}
      <div className={pad ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[22px] font-semibold tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className="rounded-xl border border-zinc-200/80 bg-surface px-5 py-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
      <div className="text-[13px] text-zinc-500">{label}</div>
      <div className={cx('tabular mt-1 text-2xl font-semibold tracking-tight', tone === 'good' && 'text-emerald-700', tone === 'warn' && 'text-amber-700', tone === 'bad' && 'text-red-700')}>{value}</div>
      {hint && <div className="mt-1 text-xs text-zinc-500">{hint}</div>}
    </div>
  );
}

const BADGE: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-600/15',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-red-50 text-red-700 ring-red-600/15',
  blue: 'bg-brand-50 text-brand-700 ring-brand-600/15',
  gray: 'bg-zinc-100 text-zinc-700 ring-zinc-500/15',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/15',
};
export function Badge({ children, color = 'gray' }: { children: ReactNode; color?: keyof typeof BADGE }) {
  return <span className={cx('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap', BADGE[color])}>{children}</span>;
}

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-semibold text-ink/80"
      style={{ width: size, height: size, fontSize: size * 0.36, background: `oklch(var(--avatar-l) var(--avatar-c) ${hue})` }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

export function Field({ label, hint, children, error }: { label: string; hint?: string; children: ReactNode; error?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-zinc-700">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-zinc-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

const inputCls = 'block w-full rounded-lg border border-zinc-300 bg-surface px-3 text-sm text-ink shadow-xs placeholder:text-zinc-400 focus:border-brand-500 focus:outline-none focus:ring-3 focus:ring-brand-500/15';
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(inputCls, 'h-10', p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(inputCls, 'h-10 pr-8', p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea {...p} className={cx(inputCls, 'py-2', p.className)} />;

export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon && <div className="mb-3 text-zinc-400">{icon}</div>}
      <div className="text-sm font-medium text-ink">{title}</div>
      {children && <div className="mt-1 max-w-sm text-sm text-zinc-500">{children}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('animate-pulse rounded-md bg-zinc-200/70', className)} />;
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{(error as Error).message}</div>;
}

/** Right-side panel for details. Closes on Escape. */
export function Drawer({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[1px]" onClick={onClose} />
      <div className={cx('absolute inset-y-0 right-0 flex w-full flex-col bg-surface shadow-2xl', wide ? 'max-w-2xl' : 'max-w-lg')} style={{ animation: 'rise .25s cubic-bezier(.2,.8,.2,1) both' }}>
        <header className="flex items-center justify-between border-b border-zinc-100 px-5 py-4">
          <h2 className="text-base font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors', checked ? 'bg-emerald-600' : 'bg-zinc-300')}
    >
      <span className={cx('absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-surface shadow transition-transform duration-200', checked && 'translate-x-5')} />
    </button>
  );
}

export function Progress({ value, className }: { value: number; className?: string }) {
  return (
    <div className={cx('h-1.5 w-full overflow-hidden rounded-full bg-zinc-100', className)}>
      <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-zinc-100 text-xs font-medium text-zinc-500">
            {head.map((h, i) => (
              <th key={i} className="px-5 py-2.5 font-medium whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-100">{children}</tbody>
      </table>
    </div>
  );
}
export const Td = ({ children, className }: { children?: ReactNode; className?: string }) => <td className={cx('px-5 py-3 align-middle', className)}>{children}</td>;

export const STATUS_COLOR: Record<string, 'green' | 'amber' | 'red' | 'blue' | 'gray' | 'violet'> = {
  present: 'green',
  late: 'amber',
  half_day: 'amber',
  on_leave: 'blue',
  absent: 'red',
  holiday: 'violet',
  not_in: 'gray',
  pending: 'amber',
  approved: 'green',
  rejected: 'red',
  cancelled: 'gray',
  open: 'amber',
  in_progress: 'blue',
  waiting: 'violet',
  resolved: 'green',
  closed: 'gray',
  in_stock: 'green',
  reserved: 'violet',
  assigned: 'blue',
  repair: 'amber',
  retired: 'gray',
};
export const STATUS_LABEL: Record<string, string> = {
  present: 'Present',
  late: 'Late',
  half_day: 'Half day',
  on_leave: 'On leave',
  absent: 'Absent',
  holiday: 'Holiday',
  not_in: 'Not in yet',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  open: 'Open',
  in_progress: 'In progress',
  waiting: 'Waiting for reply',
  resolved: 'Resolved',
  closed: 'Closed',
  in_stock: 'In stock',
  reserved: 'Kept for joiner',
  assigned: 'In use',
  repair: 'In repair',
  retired: 'Retired',
};

/** Light / Dark / System switch (the choice is saved in this browser). */
export function ThemeSwitch({ className }: { className?: string }) {
  const [pref, setPref] = useTheme();
  const opts = [
    { v: 'light' as const, icon: <Sun size={14} />, label: 'Light' },
    { v: 'dark' as const, icon: <Moon size={14} />, label: 'Dark' },
    { v: 'system' as const, icon: <Monitor size={14} />, label: 'Same as device' },
  ];
  return (
    <div role="radiogroup" aria-label="Theme" className={cx('inline-flex rounded-lg border border-zinc-200 bg-surface p-0.5', className)}>
      {opts.map((o) => (
        <button
          key={o.v}
          role="radio"
          aria-checked={pref === o.v}
          title={o.label}
          aria-label={o.label}
          onClick={() => setPref(o.v)}
          className={cx('grid h-7 w-7 place-items-center rounded-md transition-colors', pref === o.v ? 'bg-zinc-100 text-ink' : 'text-zinc-500 hover:text-ink')}
        >
          {o.icon}
        </button>
      ))}
    </div>
  );
}

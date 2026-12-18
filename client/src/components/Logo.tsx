/** The Ace Vector mark. `dark` is for the graphite panels (sidebar), which stay dark in both themes. */
export function Logo({ dark }: { dark?: boolean }) {
  const tile = dark ? '#ffffff' : 'var(--color-ink)';
  const mark = dark ? '#14181b' : 'var(--color-surface)';
  return (
    <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" style={{ fill: tile }} />
        <path d="M8 23 16 8l8 15" fill="none" style={{ stroke: mark }} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 18h9" stroke="#10b981" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className={dark ? 'text-white' : 'text-ink'}>Ace Vector</span>
    </span>
  );
}

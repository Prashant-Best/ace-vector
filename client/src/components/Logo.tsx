export function Logo({ dark }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold tracking-tight">
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill={dark ? '#ffffff' : '#101828'} />
        <path d="M8 23 16 8l8 15" fill="none" stroke={dark ? '#101828' : '#ffffff'} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 18h9" stroke="#3b6cf5" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className={dark ? 'text-white' : 'text-ink'}>Ace Vector</span>
    </span>
  );
}

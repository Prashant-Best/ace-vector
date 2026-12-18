import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { api } from './api';

export type Role = 'company_admin' | 'hr' | 'it' | 'manager' | 'employee' | 'new_joiner' | 'candidate';

export interface Session {
  user: { id: string; name: string; email: string; isPlatformAdmin: boolean } | null;
  activeOrgId: string | null;
  role: Role | null;
  roleLabel: string | null;
  portal: string;
  organizations: { id: string; name: string; slug: string; role: Role; roleLabel: string }[];
}

export function useSession() {
  return useQuery({ queryKey: ['session'], queryFn: () => api.get<Session>('/auth/me'), staleTime: 60_000 });
}

export function useAuthActions() {
  const qc = useQueryClient();
  return {
    setSession: (s: Session) => {
      qc.clear();
      qc.setQueryData(['session'], s);
    },
    logout: async () => {
      await api.post('/auth/logout');
      qc.clear();
      qc.setQueryData(['session'], { user: null } as unknown as Session);
    },
  };
}

/** Client-side guard for navigation only. The server checks every request regardless. */
export function RequirePortal({ portal, children }: { portal: string; children: ReactNode }) {
  const { data, isLoading } = useSession();
  const loc = useLocation();
  if (isLoading) return <div className="grid h-dvh place-items-center text-sm text-zinc-500">Loading…</div>;
  if (!data?.user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  if (data.portal !== portal) return <Navigate to={data.portal} replace />;
  return <>{children}</>;
}

export const can = {
  manageAutomations: (r: Role | null) => r === 'company_admin',
  hr: (r: Role | null) => r === 'company_admin' || r === 'hr',
  costs: (r: Role | null) => r === 'company_admin' || r === 'hr',
};

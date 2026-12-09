'use client';

import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { CurrentUser, Permission } from '@/server/auth/permissions';
import type { Organ, Campaign, DonationType } from '@/server/repositories/reference';
import type { Period } from '@/server/repositories/periods';
import { ApiError, apiGet, errorMessage } from './api';

export interface ReferenceData {
  period: Period;
  periods: Period[];
  organs: Organ[];
  campaigns: Campaign[];
  donationTypes: DonationType[];
}

export interface AuthInfo {
  method: 'password' | 'access' | 'dev';
  /** Masih memakai kata sandi sementara dari admin. */
  mustChangePassword: boolean;
  hasPassword: boolean;
}

/** Halaman yang bisa dibuka tanpa login. */
export const PUBLIC_PATHS = ['/login'];

type SessionState =
  | { status: 'loading' }
  | { status: 'public' }
  | { status: 'unauthenticated' }
  | { status: 'error'; message: string }
  | { status: 'password_change'; user: CurrentUser; auth: AuthInfo }
  | { status: 'ready'; user: CurrentUser; permissions: Permission[]; reference: ReferenceData; auth: AuthInfo };

interface SessionValue {
  state: SessionState;
  reload: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

/** Data pengguna dan data pilihan (organ, campaign) dimuat sekali untuk semua halaman. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const isPublic = PUBLIC_PATHS.includes(usePathname());
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (isPublic) return;
    let cancelled = false;
    async function load(): Promise<SessionState> {
      const me = await apiGet<{ user: CurrentUser; permissions: Permission[]; auth: AuthInfo }>('/api/me');
      // Data pilihan baru boleh dimuat setelah kata sandi sementara diganti.
      if (me.auth.mustChangePassword) return { status: 'password_change', user: me.user, auth: me.auth };
      const reference = await apiGet<ReferenceData>('/api/reference');
      return { status: 'ready', user: me.user, permissions: me.permissions, reference, auth: me.auth };
    }
    load()
      .then(next => {
        if (!cancelled) setState(next);
      })
      .catch(error => {
        if (cancelled) return;
        setState(error instanceof ApiError && error.status === 401 ? { status: 'unauthenticated' } : { status: 'error', message: errorMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, isPublic]);

  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt(value => value + 1);
  }, []);

  return <SessionContext.Provider value={{ state: isPublic ? { status: 'public' } : state, reload }}>{children}</SessionContext.Provider>;
}

export function useSessionState() {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSessionState harus dipakai di dalam SessionProvider');
  return value;
}

/** Untuk halaman yang hanya dirender setelah sesi siap (lihat AppShell). */
export function useSession() {
  const { state } = useSessionState();
  if (state.status !== 'ready') throw new Error('Sesi belum siap');
  const can = (permission: Permission) => state.permissions.includes(permission);
  const organName = (id: string | null | undefined) => state.reference.organs.find(organ => organ.id === id)?.name ?? '';
  return { ...state, can, organName };
}

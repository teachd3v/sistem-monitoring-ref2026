'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { CurrentUser, Permission } from '@/server/auth/permissions';
import type { Organ, Campaign, DonationType } from '@/server/repositories/reference';
import type { Period } from '@/server/repositories/periods';
import { apiGet, errorMessage } from './api';

export interface ReferenceData {
  period: Period;
  periods: Period[];
  organs: Organ[];
  campaigns: Campaign[];
  donationTypes: DonationType[];
}

type SessionState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; user: CurrentUser; permissions: Permission[]; reference: ReferenceData };

interface SessionValue {
  state: SessionState;
  reload: () => void;
}

const SessionContext = createContext<SessionValue | null>(null);

/** Data pengguna dan data pilihan (organ, campaign) dimuat sekali untuk semua halaman. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiGet<{ user: CurrentUser; permissions: Permission[] }>('/api/me'),
      apiGet<ReferenceData>('/api/reference'),
    ])
      .then(([me, reference]) => {
        if (!cancelled) setState({ status: 'ready', user: me.user, permissions: me.permissions, reference });
      })
      .catch(error => {
        if (!cancelled) setState({ status: 'error', message: errorMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt(value => value + 1);
  }, []);

  return <SessionContext.Provider value={{ state, reload }}>{children}</SessionContext.Provider>;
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

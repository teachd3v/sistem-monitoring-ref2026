'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { apiGet, errorMessage } from './api';

export type ApiState<T> =
  | { status: 'loading'; data: T | null }
  | { status: 'error'; message: string; data: T | null }
  | { status: 'ready'; data: T };

type Params = Record<string, string | number | null | undefined>;

/**
 * GET dengan pembatalan otomatis saat parameter berubah. Data lama tetap ada selama
 * memuat ulang supaya halaman tidak berkedip kosong.
 */
export function useApi<T>(path: string | null, params: Params = {}) {
  const [state, setState] = useState<ApiState<T>>({ status: 'loading', data: null });
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify(params);
  const dataRef = useRef<T | null>(null);

  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setState({ status: 'loading', data: dataRef.current });
    apiGet<T>(path, JSON.parse(key) as Params, controller.signal)
      .then(data => {
        dataRef.current = data;
        setState({ status: 'ready', data });
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        setState({ status: 'error', message: errorMessage(error), data: dataRef.current });
      });
    return () => controller.abort();
  }, [path, key, attempt]);

  const reload = useCallback(() => setAttempt(value => value + 1), []);
  return { state, reload };
}

/** Nilai yang baru berubah setelah pengguna berhenti mengetik. */
export function useDebounced<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

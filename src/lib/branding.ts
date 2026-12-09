'use client';

import { useEffect, useSyncExternalStore } from 'react';

export interface Branding {
  /** Nama periode aktif, mis. "Ramadan EduAction Festival 2026". */
  name: string | null;
  logoUrl: string | null;
  faviconUrl: string | null;
}

// Logo dan favicon periode aktif, diambil sekali per halaman dan dipakai bersama oleh header,
// halaman login, dan favicon. Rute ini publik, jadi juga jalan sebelum login.
let current: Branding | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function load(force = false) {
  if (loading && !force) return loading;
  loading = fetch('/api/branding', { credentials: 'same-origin', cache: force ? 'no-store' : 'default' })
    .then(response => (response.ok ? (response.json() as Promise<Branding>) : null))
    .catch(() => null)
    .then(data => {
      // Kalau gagal, header tetap tampil tanpa logo dan favicon bawaan tetap dipakai.
      current = data ?? { name: null, logoUrl: null, faviconUrl: null };
      listeners.forEach(listener => listener());
    });
  return loading;
}

/** Muat ulang setelah admin mengganti logo/favicon periode aktif. */
export function refreshBranding() {
  return load(true);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  void load();
  return () => listeners.delete(listener);
}

/** null selama masih dimuat. */
export function useBranding(): Branding | null {
  const branding = useSyncExternalStore(subscribe, () => current, () => null);

  useEffect(() => {
    if (!branding?.faviconUrl) return;
    let link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = branding.faviconUrl;
  }, [branding?.faviconUrl]);

  return branding;
}

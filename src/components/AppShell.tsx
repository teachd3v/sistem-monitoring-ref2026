'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { ROLE_LABELS, type Permission } from '@/server/auth/permissions';
import { SESSION_EXPIRED_EVENT } from '@/lib/api';
import { useSessionState } from '@/lib/session';
import { Alert, Button, LoadingBlock, cx } from './ui';

export const NAV_ITEMS: { href: string; label: string; permission: Permission | null }[] = [
  { href: '/', label: 'Beranda', permission: null },
  { href: '/dashboard', label: 'Dashboard', permission: 'dashboard:read' },
  { href: '/validasi', label: 'Transaksi', permission: 'transactions:read' },
  { href: '/upload', label: 'Upload rekening', permission: 'transactions:import' },
  { href: '/event', label: 'Lapor event', permission: 'activities:create' },
  { href: '/kemitraan', label: 'Lapor kemitraan', permission: 'activities:create' },
  { href: '/pengguna', label: 'Pengguna', permission: 'users:manage' },
];

// Logout Cloudflare Access menghapus sesi login di semua aplikasi tim.
const LOGOUT_URL = '/cdn-cgi/access/logout';

export function AppShell({ children }: { children: ReactNode }) {
  const { state, reload } = useSessionState();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);

  useEffect(() => {
    const onExpired = () => setSessionExpired(true);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const items = state.status === 'ready' ? NAV_ITEMS.filter(item => !item.permission || state.permissions.includes(item.permission)) : [];
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href));

  return (
    <div className="min-h-dvh bg-slate-50">
      <a
        href="#konten"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:font-semibold"
      >
        Langsung ke konten
      </a>
      <header className="sticky top-0 z-40 bg-emerald-800 text-white shadow-sm print:hidden">
        <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="flex min-h-11 items-center gap-2 font-bold tracking-wide">
            {/* Logo berwarna di latar putih supaya tetap terbaca di header hijau tua. */}
            <span className="rounded-md bg-white px-1.5 py-1">
              <img src="/ref-logo.webp" alt="" width={56} height={32} className="block h-8 w-14" />
            </span>
            <span>Monitoring REF</span>
          </Link>

          <nav aria-label="Menu utama" className="hidden flex-1 xl:block">
            <ul className="flex gap-1">
              {items.map(item => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isActive(item.href) ? 'page' : undefined}
                    className={cx(
                      'block whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-white',
                      isActive(item.href) ? 'bg-emerald-950/60 text-white' : 'text-emerald-50 hover:bg-emerald-700',
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <div className="ml-auto flex items-center gap-3">
            {state.status === 'ready' && (
              <div className="hidden text-right text-xs leading-tight sm:block">
                <p className="font-semibold">{state.user.displayName}</p>
                <p className="text-emerald-100">{ROLE_LABELS[state.user.role]}</p>
              </div>
            )}
            <a href={LOGOUT_URL} className="hidden rounded-md px-3 py-2 text-sm font-medium text-emerald-50 hover:bg-emerald-700 xl:block">
              Keluar
            </a>
            <button
              type="button"
              aria-expanded={menuOpen}
              aria-controls="menu-ponsel"
              onClick={() => setMenuOpen(open => !open)}
              className="min-h-11 rounded-md px-4 py-2 text-sm font-medium hover:bg-emerald-700 xl:hidden"
            >
              Menu
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav id="menu-ponsel" aria-label="Menu utama" className="border-t border-emerald-700 px-4 pb-3 xl:hidden">
            <ul className="space-y-1 pt-2">
              {items.map(item => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    aria-current={isActive(item.href) ? 'page' : undefined}
                    className={cx('block min-h-11 rounded-md px-3 py-2.5', isActive(item.href) ? 'bg-emerald-950/60' : 'hover:bg-emerald-700')}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
              <li>
                <a href={LOGOUT_URL} className="block min-h-11 rounded-md px-3 py-2.5 hover:bg-emerald-700">
                  Keluar
                </a>
              </li>
            </ul>
          </nav>
        )}
      </header>

      <main id="konten" className="mx-auto max-w-7xl px-4 py-6 sm:px-6 print:max-w-none print:p-0">
        <div aria-live="assertive">{sessionExpired && <SessionExpiredNotice />}</div>
        {state.status === 'loading' && <LoadingBlock label="Memuat akun…" />}
        {state.status === 'error' && (
          <div className="mx-auto max-w-xl space-y-4">
            <Alert tone="error" title="Kamu belum bisa masuk">
              {state.message}
            </Alert>
            <div className="flex gap-2">
              {!sessionExpired && <Button onClick={reload}>Coba lagi</Button>}
              <a href={LOGOUT_URL} className="inline-flex items-center rounded-lg px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                Login dengan email lain
              </a>
            </div>
          </div>
        )}
        {state.status === 'ready' && children}
      </main>
    </div>
  );
}

/**
 * Sesi Cloudflare Access habis. Muat ulang membuka halaman login, tapi isian yang belum
 * tersimpan hilang; login di tab baru membiarkan isian di tab ini tetap ada.
 */
function SessionExpiredNotice() {
  return (
    <div className="mb-6">
      <Alert tone="warning" title="Sesi login sudah habis">
        <p>
          Muat ulang halaman untuk login lagi. Ada isian yang belum tersimpan?{' '}
          <a href="/" target="_blank" rel="noopener" className="font-semibold underline">
            Login di tab baru
          </a>
          , lalu kembali ke sini dan simpan lagi.
        </p>
        <Button tone="primary" onClick={() => window.location.reload()} className="mt-3">
          Muat ulang halaman
        </Button>
      </Alert>
    </div>
  );
}

/** Pesan untuk halaman yang tidak boleh dibuka oleh peran pengguna. */
export function NoAccess({ children }: { children?: ReactNode }) {
  return (
    <Alert tone="warning" title="Halaman ini bukan untuk peranmu">
      {children ?? 'Minta admin menambahkan akses kalau kamu memang perlu membuka halaman ini.'}{' '}
      <Link href="/" className="font-semibold underline">
        Kembali ke beranda
      </Link>
    </Alert>
  );
}

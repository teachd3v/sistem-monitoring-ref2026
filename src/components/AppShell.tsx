'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { ROLE_LABELS, type Permission } from '@/server/auth/permissions';
import { apiPost, SESSION_EXPIRED_EVENT } from '@/lib/api';
import { useSessionState, type AuthInfo } from '@/lib/session';
import { ChangePasswordForm } from './ChangePasswordForm';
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

// Masa peralihan: pengguna yang masuk lewat Cloudflare Access keluar lewat Access.
const ACCESS_LOGOUT_URL = '/cdn-cgi/access/logout';

const loginUrl = () => `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;

async function logout(method: AuthInfo['method'] | null) {
  if (method === 'access') {
    window.location.assign(ACCESS_LOGOUT_URL);
    return;
  }
  // Cookie tetap dihapus server walau request gagal di tengah jalan; halaman login tetap dibuka.
  await apiPost('/api/auth/logout', {}).catch(() => undefined);
  window.location.replace('/login');
}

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

  useEffect(() => {
    if (state.status === 'unauthenticated') window.location.replace(loginUrl());
  }, [state.status]);

  // Halaman login tampil sendiri, tanpa kerangka aplikasi.
  if (state.status === 'public') return <>{children}</>;

  const items = state.status === 'ready' ? NAV_ITEMS.filter(item => !item.permission || state.permissions.includes(item.permission)) : [];
  const signedIn = state.status === 'ready' || state.status === 'password_change' ? state : null;
  const authMethod = signedIn?.auth.method ?? null;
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
            {signedIn && (
              <div className="hidden text-right text-xs leading-tight sm:block">
                <p className="font-semibold">{signedIn.user.displayName}</p>
                <p className="text-emerald-100">{ROLE_LABELS[signedIn.user.role]}</p>
              </div>
            )}
            {state.status === 'ready' && (
              <Link
                href="/akun"
                aria-current={isActive('/akun') ? 'page' : undefined}
                className="hidden min-h-11 items-center rounded-md px-3 text-sm font-medium text-emerald-50 hover:bg-emerald-700 xl:flex"
              >
                Akun
              </Link>
            )}
            {signedIn && (
              <button
                type="button"
                onClick={() => logout(authMethod)}
                className={cx(
                  'min-h-11 rounded-md px-3 text-sm font-medium text-emerald-50 hover:bg-emerald-700',
                  state.status === 'ready' && 'hidden xl:block',
                )}
              >
                Keluar
              </button>
            )}
            {state.status === 'ready' && (
              <button
                type="button"
                aria-expanded={menuOpen}
                aria-controls="menu-ponsel"
                onClick={() => setMenuOpen(open => !open)}
                className="min-h-11 rounded-md px-4 py-2 text-sm font-medium hover:bg-emerald-700 xl:hidden"
              >
                Menu
              </button>
            )}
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
                <Link
                  href="/akun"
                  onClick={() => setMenuOpen(false)}
                  aria-current={isActive('/akun') ? 'page' : undefined}
                  className={cx('block min-h-11 rounded-md px-3 py-2.5', isActive('/akun') ? 'bg-emerald-950/60' : 'hover:bg-emerald-700')}
                >
                  Akun
                </Link>
              </li>
              <li>
                <button type="button" onClick={() => logout(authMethod)} className="block min-h-11 w-full rounded-md px-3 py-2.5 text-left hover:bg-emerald-700">
                  Keluar
                </button>
              </li>
            </ul>
          </nav>
        )}
      </header>

      <main id="konten" className="mx-auto max-w-7xl px-4 py-6 sm:px-6 print:max-w-none print:p-0">
        <div aria-live="assertive">{sessionExpired && <SessionExpiredNotice />}</div>
        {state.status === 'loading' && <LoadingBlock label="Memuat akun…" />}
        {state.status === 'unauthenticated' && <LoadingBlock label="Membuka halaman login…" />}
        {state.status === 'password_change' && (
          <div className="mx-auto max-w-md space-y-4">
            <h1 className="text-xl font-bold text-slate-900">Ganti kata sandi sementara</h1>
            <p className="text-sm text-slate-600">
              Kamu masuk dengan kata sandi sementara dari admin. Buat kata sandi sendiri dulu sebelum memakai aplikasi. Hanya kamu yang tahu kata sandi barunya.
            </p>
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <ChangePasswordForm askCurrent email={state.user.email} forced onDone={reload} />
            </div>
          </div>
        )}
        {state.status === 'error' && (
          <div className="mx-auto max-w-xl space-y-4">
            <Alert tone="error" title="Kamu belum bisa masuk">
              {state.message}
            </Alert>
            <div className="flex gap-2">
              {!sessionExpired && <Button onClick={reload}>Coba lagi</Button>}
              <Button tone="ghost" onClick={() => logout(null)}>
                Login dengan akun lain
              </Button>
            </div>
          </div>
        )}
        {state.status === 'ready' && children}
      </main>
    </div>
  );
}

/**
 * Sesi login habis di tengah pemakaian. Pindah ke halaman login membuang isian yang belum
 * tersimpan; login di tab baru membiarkan isian di tab ini tetap ada.
 */
function SessionExpiredNotice() {
  return (
    <div className="mb-6">
      <Alert tone="warning" title="Sesi login sudah habis">
        <p>
          Login lagi untuk melanjutkan. Ada isian yang belum tersimpan?{' '}
          <a href="/login" target="_blank" rel="noopener" className="font-semibold underline">
            Login di tab baru
          </a>
          , lalu kembali ke sini dan simpan lagi.
        </p>
        <Button tone="primary" onClick={() => window.location.assign(loginUrl())} className="mt-3">
          Login lagi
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

'use client';

import { useState } from 'react';
import { ApiError, apiPost, errorMessage } from '@/lib/api';
import { useBranding } from '@/lib/branding';
import { Alert, Button, TextField } from '@/components/ui';

/** Hanya path di aplikasi ini (bukan '//domain-lain') supaya tidak bisa dipakai untuk mengalihkan ke situs lain. */
function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get('next');
  return next && next.startsWith('/') && !next.startsWith('//') && !next.startsWith('/login') ? next : '/';
}

export default function LoginPage() {
  const branding = useBranding();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [status, setStatus] = useState<{ kind: 'idle' | 'busy' } | { kind: 'error'; title: string; message: string }>({ kind: 'idle' });

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const found = { ...(email.trim() ? {} : { email: 'Isi emailmu.' }), ...(password ? {} : { password: 'Isi kata sandimu.' }) };
    setErrors(found);
    const firstInvalid = Object.keys(found)[0];
    if (firstInvalid) {
      form.querySelector<HTMLInputElement>(`[name="${firstInvalid}"]`)?.focus();
      return;
    }
    setStatus({ kind: 'busy' });
    try {
      await apiPost('/api/auth/login', { email: email.trim(), password });
      // Muat ulang penuh supaya semua data sesi diambil dengan akun yang baru masuk.
      window.location.replace(safeNext());
    } catch (error) {
      setPassword('');
      const tooMany = error instanceof ApiError && error.status === 429;
      setStatus({ kind: 'error', title: tooMany ? 'Login dikunci sementara' : 'Belum bisa masuk', message: errorMessage(error) });
      form.querySelector<HTMLInputElement>('[name="password"]')?.focus();
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 py-10">
      <main id="konten" className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          {/* Tinggi dipesan sejak awal supaya form tidak bergeser saat logo selesai dimuat. */}
          <div className="flex h-16 items-center">
            {branding?.logoUrl && <img src={branding.logoUrl} alt={branding.name ?? ''} height={64} className="h-16 w-auto max-w-60 object-contain" />}
          </div>
          <h1 className="text-xl font-bold text-slate-900">Masuk ke Monitoring REF</h1>
        </div>
        <form onSubmit={submit} noValidate className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div aria-live="assertive">
            {status.kind === 'error' && (
              <Alert tone="error" title={status.title}>
                {status.message}
              </Alert>
            )}
          </div>
          <TextField
            label="Email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={email}
            onChange={event => setEmail(event.target.value)}
            error={errors.email}
          />
          <TextField
            label="Kata sandi"
            name="password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            required
            value={password}
            onChange={event => setPassword(event.target.value)}
            error={errors.password}
          />
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={showPassword} onChange={event => setShowPassword(event.target.checked)} className="size-4 accent-emerald-700" />
            Tampilkan kata sandi
          </label>
          <Button type="submit" tone="primary" busy={status.kind === 'busy'} busyLabel="Memeriksa…" className="w-full">
            Masuk
          </Button>
        </form>
        <p className="mt-4 text-center text-sm text-slate-600">Lupa kata sandi atau belum punya akun? Hubungi admin untuk dibuatkan kata sandi sementara.</p>
      </main>
    </div>
  );
}

'use client';

import { useState } from 'react';
import type { ManagedUser } from '@/server/repositories/users';
import { apiPost, errorMessage } from '@/lib/api';
import { Alert, Button } from './ui';

type State =
  | { step: 'idle' }
  | { step: 'confirm' }
  | { step: 'busy' }
  | { step: 'shown'; password: string; copied: boolean }
  | { step: 'error'; message: string };

/**
 * Admin membuat kata sandi sementara untuk pengguna lain. Kata sandinya hanya tampil sekali
 * di sini; server hanya menyimpan hash-nya.
 */
export function TemporaryPasswordSection({ user, onIssued }: { user: ManagedUser; onIssued: () => void }) {
  const [state, setState] = useState<State>({ step: 'idle' });
  const firstName = user.displayName.split(' ')[0];

  async function issue() {
    setState({ step: 'busy' });
    try {
      const result = await apiPost<{ temporaryPassword: string }>(`/api/users/${encodeURIComponent(user.id)}/password`, {});
      setState({ step: 'shown', password: result.temporaryPassword, copied: false });
      onIssued();
    } catch (error) {
      setState({ step: 'error', message: errorMessage(error) });
    }
  }

  async function copy(password: string) {
    try {
      await navigator.clipboard.writeText(password);
      setState({ step: 'shown', password, copied: true });
    } catch {
      // Clipboard bisa diblokir browser; kata sandi tetap bisa diseleksi dan disalin manual.
    }
  }

  const status = user.mustChangePassword
    ? `${firstName} masih memakai kata sandi sementara dan belum menggantinya.`
    : user.hasPassword
      ? `${firstName} sudah punya kata sandi sendiri.`
      : `${firstName} belum punya kata sandi, jadi belum bisa login.`;

  return (
    <section aria-labelledby="password-heading" className="space-y-3 border-t border-slate-200 pt-4">
      <h3 id="password-heading" className="text-sm font-semibold text-slate-900">
        Kata sandi
      </h3>
      {state.step !== 'shown' && <p className="text-sm text-slate-600">{status}</p>}

      <div aria-live="polite" className="space-y-3">
        {state.step === 'confirm' && (
          <Alert tone="warning" title="Ganti kata sandi pengguna ini?">
            <p>Kata sandi {firstName} yang sekarang tidak berlaku lagi, dan ia langsung dikeluarkan dari semua perangkat.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button tone="primary" onClick={issue}>
                Ya, buat kata sandi sementara
              </Button>
              <Button tone="ghost" onClick={() => setState({ step: 'idle' })}>
                Batal
              </Button>
            </div>
          </Alert>
        )}
        {state.step === 'error' && (
          <Alert tone="error" title="Kata sandi sementara gagal dibuat">
            {state.message}
          </Alert>
        )}
        {state.step === 'shown' && (
          <Alert tone="success" title="Kata sandi sementara sudah dibuat">
            <p>
              Kirim ke {firstName} lewat pesan pribadi, bersama alamat {window.location.origin} dan emailnya ({user.email}). Kata sandi ini hanya tampil sekali dan
              wajib diganti saat ia login pertama kali.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <output aria-label="Kata sandi sementara" className="select-all rounded-md bg-white px-3 py-2 font-mono text-base tracking-wide text-slate-900 ring-1 ring-emerald-300">
                {state.password}
              </output>
              <Button onClick={() => copy(state.password)}>{state.copied ? 'Tersalin ✓' : 'Salin'}</Button>
            </div>
          </Alert>
        )}
      </div>

      {(state.step === 'idle' || state.step === 'error' || state.step === 'busy') && (
        <Button
          busy={state.step === 'busy'}
          busyLabel="Membuat…"
          onClick={() => (user.hasPassword ? setState({ step: 'confirm' }) : issue())}
        >
          {user.hasPassword ? 'Reset kata sandi' : 'Buat kata sandi sementara'}
        </Button>
      )}
    </section>
  );
}

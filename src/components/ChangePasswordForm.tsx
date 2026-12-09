'use client';

import { useState } from 'react';
import { ApiError, apiPost, errorMessage } from '@/lib/api';
import { Alert, Button, TextField } from './ui';

const MIN_LENGTH = 10;

type Fields = { currentPassword: string; newPassword: string; confirmPassword: string };

/**
 * Ganti kata sandi sendiri. `forced` dipakai saat login pertama dengan kata sandi
 * sementara dari admin: pengguna belum bisa memakai aplikasi sebelum menggantinya.
 */
export function ChangePasswordForm({ askCurrent, email, forced = false, onDone }: { askCurrent: boolean; email: string; forced?: boolean; onDone?: () => void }) {
  const [values, setValues] = useState<Fields>({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({});
  const [status, setStatus] = useState<{ kind: 'idle' | 'busy' | 'done' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const [showPasswords, setShowPasswords] = useState(false);

  const set = (key: keyof Fields) => (event: React.ChangeEvent<HTMLInputElement>) => {
    setValues(current => ({ ...current, [key]: event.target.value }));
    setErrors(current => ({ ...current, [key]: undefined }));
  };

  function validate(): Partial<Record<keyof Fields, string>> {
    const found: Partial<Record<keyof Fields, string>> = {};
    if (askCurrent && !values.currentPassword) found.currentPassword = 'Wajib diisi.';
    if (values.newPassword.length < MIN_LENGTH) found.newPassword = `Minimal ${MIN_LENGTH} karakter.`;
    if (values.confirmPassword !== values.newPassword) found.confirmPassword = 'Belum sama dengan kata sandi baru.';
    return found;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const found = validate();
    setErrors(found);
    const firstInvalid = Object.keys(found)[0];
    if (firstInvalid) {
      form.querySelector<HTMLInputElement>(`[name="${firstInvalid}"]`)?.focus();
      return;
    }
    setStatus({ kind: 'busy' });
    try {
      await apiPost('/api/auth/password', { currentPassword: values.currentPassword, newPassword: values.newPassword });
      setValues({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setStatus({ kind: 'done' });
      onDone?.();
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length > 0) {
        setErrors(error.fields as Partial<Record<keyof Fields, string>>);
        form.querySelector<HTMLInputElement>(`[name="${Object.keys(error.fields)[0]}"]`)?.focus();
      }
      setStatus({ kind: 'error', message: errorMessage(error) });
    }
  }

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {/* Membantu password manager menyimpan kata sandi baru untuk akun yang benar. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <div aria-live="polite">
        {status.kind === 'done' && !forced && (
          <Alert tone="success" title="Kata sandi sudah diganti">
            Sesi login di perangkat lain sudah dikeluarkan.
          </Alert>
        )}
        {status.kind === 'error' && (
          <Alert tone="error" title="Kata sandi belum diganti">
            {status.message}
          </Alert>
        )}
      </div>
      {askCurrent && (
        <TextField
          label={forced ? 'Kata sandi sementara' : 'Kata sandi saat ini'}
          name="currentPassword"
          type={showPasswords ? 'text' : 'password'}
          autoComplete="current-password"
          required
          value={values.currentPassword}
          onChange={set('currentPassword')}
          error={errors.currentPassword}
          hint={forced ? 'Yang kamu terima dari admin.' : undefined}
        />
      )}
      <TextField
        label="Kata sandi baru"
        name="newPassword"
        type={showPasswords ? 'text' : 'password'}
        autoComplete="new-password"
        required
        value={values.newPassword}
        onChange={set('newPassword')}
        error={errors.newPassword}
        hint={`Minimal ${MIN_LENGTH} karakter. Gabungan beberapa kata lebih mudah diingat, mis. "kopi pagi di bogor".`}
      />
      <TextField
        label="Ulangi kata sandi baru"
        name="confirmPassword"
        type={showPasswords ? 'text' : 'password'}
        autoComplete="new-password"
        required
        value={values.confirmPassword}
        onChange={set('confirmPassword')}
        error={errors.confirmPassword}
      />
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={showPasswords} onChange={event => setShowPasswords(event.target.checked)} className="size-4 accent-emerald-700" />
        Tampilkan kata sandi
      </label>
      <Button type="submit" tone="primary" busy={status.kind === 'busy'} busyLabel="Menyimpan…">
        {forced ? 'Simpan dan lanjutkan' : 'Ganti kata sandi'}
      </Button>
    </form>
  );
}

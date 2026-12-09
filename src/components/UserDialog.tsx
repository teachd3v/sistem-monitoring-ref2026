'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ROLE_LABELS, ROLES, type Role } from '@/server/auth/permissions';
import type { ManagedUser } from '@/server/repositories/users';
import { ApiError, apiPost, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { TemporaryPasswordSection } from './TemporaryPassword';
import { Alert, Button, Dialog, SelectField, TextField } from './ui';

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: 'Semua akses, termasuk mengelola pengguna dan membuka ulang transaksi tervalidasi.',
  validator: 'Memeriksa, mengedit, memvalidasi, dan menolak transaksi.',
  finance: 'Upload rekening koran. Kalau diberi organ, hanya bisa upload untuk organ itu.',
  viewer: 'Melihat dashboard dan transaksi organnya saja, serta melapor event dan kemitraan.',
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Submit = { status: 'idle' } | { status: 'busy' } | { status: 'error'; message: string; fields: Record<string, string>; conflict: boolean };

interface Form {
  displayName: string;
  email: string;
  role: Role;
  organId: string;
  isActive: boolean;
}

/** Cek di browser supaya kesalahan umum langsung terlihat; server tetap memeriksa ulang. */
function checkForm(form: Form, emailRequired: boolean): Record<string, string> {
  const fields: Record<string, string> = {};
  if (!form.displayName.trim()) fields.displayName = 'Wajib diisi.';
  const email = form.email.trim();
  if (!email && emailRequired) fields.email = 'Wajib diisi.';
  else if (email && !EMAIL_PATTERN.test(email)) fields.email = 'Contoh: nama@domain.com';
  if (form.role === 'viewer' && !form.organId) fields.organId = 'Pilih organ untuk viewer.';
  return fields;
}

export function UserDialog({
  user,
  onClose,
  onDone,
  onCreated,
  onPasswordIssued,
}: {
  /** null untuk menambah pengguna baru. */
  user: ManagedUser | null;
  onClose: () => void;
  onDone: (message: string) => void;
  /** Pengguna baru tersimpan; dialog dibuka lagi untuknya supaya admin bisa langsung membuat kata sandi. */
  onCreated: (created: ManagedUser) => void;
  /** Daftar dimuat ulang tanpa menutup dialog, supaya kata sandi sementara tetap terlihat. */
  onPasswordIssued?: () => void;
}) {
  const { reference, user: me } = useSession();
  const isSelf = user?.id === me.id;
  const [form, setForm] = useState<Form>({
    displayName: user?.displayName ?? '',
    email: user?.email ?? '',
    role: user?.role ?? 'validator',
    organId: user?.organ?.id ?? '',
    isActive: user?.isActive ?? true,
  });
  const [submit, setSubmit] = useState<Submit>({ status: 'idle' });
  const formRef = useRef<HTMLFormElement>(null);

  // Setelah gagal, fokus pindah ke isian pertama yang salah, atau ke pesan error.
  useEffect(() => {
    if (submit.status !== 'error') return;
    const target =
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? formRef.current?.querySelector<HTMLElement>('[role="alert"]');
    target?.focus();
  }, [submit]);

  const fields = submit.status === 'error' ? submit.fields : {};
  const busy = submit.status === 'busy';
  const emailRequired = !user || user.email !== null;
  const needsOrgan = form.role === 'finance' || form.role === 'viewer';
  const update = (patch: Partial<Form>) => setForm(value => ({ ...value, ...patch }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const invalid = checkForm(form, emailRequired);
    if (Object.keys(invalid).length > 0) {
      setSubmit({ status: 'error', message: 'Periksa lagi isian yang ditandai.', fields: invalid, conflict: false });
      return;
    }
    const body = {
      displayName: form.displayName,
      email: form.email,
      role: form.role,
      organId: needsOrgan ? form.organId : null,
    };
    setSubmit({ status: 'busy' });
    try {
      if (user) {
        await apiPost(`/api/users/${encodeURIComponent(user.id)}`, { ...body, isActive: form.isActive, version: user.version });
        onDone(`Perubahan untuk ${form.displayName.trim()} tersimpan.`);
      } else {
        const { user: created } = await apiPost<{ user: ManagedUser }>('/api/users', body);
        onCreated(created);
      }
    } catch (error) {
      const apiFields = error instanceof ApiError ? error.fields : {};
      setSubmit({
        status: 'error',
        message: errorMessage(error),
        fields: apiFields,
        conflict: error instanceof ApiError && error.status === 409 && !apiFields.email,
      });
    }
  }

  return (
    <Dialog
      open
      title={user ? `Ubah ${user.displayName}` : 'Tambah pengguna'}
      description={user ? undefined : 'Setelah disimpan, kamu bisa langsung membuat kata sandi sementaranya.'}
      onClose={onClose}
    >
      <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-5">
        {submit.status === 'error' && (
          <Alert
            tone="error"
            title={submit.conflict ? 'Data ini baru saja diubah' : 'Belum tersimpan'}
            action={
              submit.conflict && (
                <Button onClick={() => onDone('')} className="self-start">
                  Muat ulang daftar
                </Button>
              )
            }
          >
            {submit.message}
          </Alert>
        )}

        <TextField
          label="Nama"
          required
          maxLength={80}
          autoComplete="off"
          value={form.displayName}
          error={fields.displayName}
          onChange={event => update({ displayName: event.target.value })}
        />
        <TextField
          label="Email"
          type="email"
          required={emailRequired}
          maxLength={254}
          autoComplete="off"
          readOnly={isSelf}
          value={form.email}
          error={fields.email}
          hint={
            isSelf
              ? 'Email akunmu sendiri hanya bisa diubah oleh admin lain.'
              : user && user.email === null
                ? 'Akun ini dari data lama dan belum punya email. Isi email supaya orangnya bisa login.'
                : 'Dipakai untuk login.'
          }
          onChange={event => update({ email: event.target.value })}
        />

        <fieldset aria-describedby={isSelf ? 'role-self-hint' : undefined}>
          <legend className="text-sm font-medium text-slate-800">
            Peran<span className="text-red-700"> *</span>
          </legend>
          {isSelf && (
            <p id="role-self-hint" className="mt-1 text-xs text-slate-600">
              Peranmu sendiri hanya bisa diubah oleh admin lain.
            </p>
          )}
          <div className="mt-1.5 grid gap-2">
            {ROLES.map(role => (
              <label
                key={role}
                className="flex cursor-pointer gap-3 rounded-lg border border-slate-300 px-3 py-2.5 text-sm has-[:checked]:border-emerald-700 has-[:checked]:bg-emerald-50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-emerald-700"
              >
                <input
                  type="radio"
                  name="role"
                  value={role}
                  checked={form.role === role}
                  disabled={isSelf && role !== form.role}
                  onChange={() => update({ role })}
                  className="mt-0.5 accent-emerald-700"
                />
                <span>
                  <span className="block font-medium text-slate-900">{ROLE_LABELS[role]}</span>
                  <span className="block text-slate-600">{ROLE_DESCRIPTIONS[role]}</span>
                </span>
              </label>
            ))}
          </div>
          {fields.role && <p className="mt-1 text-sm font-medium text-red-700">{fields.role}</p>}
        </fieldset>

        {needsOrgan && (
          <SelectField
            label="Organ"
            required={form.role === 'viewer'}
            value={form.organId}
            error={fields.organId}
            placeholder={form.role === 'viewer' ? 'Pilih organ' : 'Semua organ'}
            hint={form.role === 'viewer' ? 'Viewer hanya melihat data organ ini.' : 'Kosongkan kalau boleh upload untuk semua organ.'}
            options={reference.organs.map(organ => ({ value: organ.id, label: organ.name }))}
            onChange={event => update({ organId: event.target.value })}
          />
        )}

        {user && (
          <div>
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                checked={form.isActive}
                disabled={isSelf}
                aria-invalid={fields.isActive ? true : undefined}
                aria-describedby="active-hint"
                onChange={event => update({ isActive: event.target.checked })}
                className="mt-0.5 size-4 accent-emerald-700"
              />
              <span>
                <span className="block font-medium text-slate-900">Akun aktif</span>
                <span id="active-hint" className="block text-slate-600">
                  {isSelf
                    ? 'Akunmu sendiri tidak bisa dinonaktifkan dari sini.'
                    : 'Akun nonaktif langsung tidak bisa login, tapi riwayat validasinya tetap tersimpan.'}
                </span>
              </span>
            </label>
            {fields.isActive && <p className="mt-1 text-sm font-medium text-red-700">{fields.isActive}</p>}
          </div>
        )}

        {isSelf && user && (
          <section aria-labelledby="own-password-heading" className="space-y-3 border-t border-slate-200 pt-4">
            <h3 id="own-password-heading" className="text-sm font-semibold text-slate-900">
              Kata sandi
            </h3>
            <p className="text-sm text-slate-600">
              {user.hasPassword
                ? 'Kata sandi akunmu sendiri diganti di halaman Akun, supaya hanya kamu yang tahu.'
                : 'Kamu belum punya kata sandi. Buat sendiri di halaman Akun, supaya hanya kamu yang tahu.'}
            </p>
            <Link
              href="/akun"
              className="inline-flex min-h-11 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              {user.hasPassword ? 'Ganti kata sandi di Akun' : 'Buat kata sandi di Akun'}
            </Link>
          </section>
        )}
        {user && !isSelf && user.email && user.isActive && <TemporaryPasswordSection user={user} onIssued={() => onPasswordIssued?.()} />}
        {user && !isSelf && (!user.email || !user.isActive) && (
          <p className="border-t border-slate-200 pt-4 text-sm text-slate-600">
            {user.email ? 'Aktifkan akun ini dulu' : 'Isi email dan simpan dulu'}, lalu buka lagi untuk membuat kata sandi.
          </p>
        )}

        <div className="sticky -bottom-4 -mx-5 -mb-4 flex flex-col-reverse gap-3 border-t border-slate-200 bg-white px-5 py-4 sm:flex-row sm:justify-end">
          <Button tone="ghost" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" tone="primary" busy={busy} busyLabel="Menyimpan…">
            {user ? 'Simpan perubahan' : 'Tambah pengguna'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

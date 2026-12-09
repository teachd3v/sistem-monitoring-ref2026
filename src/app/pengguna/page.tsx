'use client';

import { useMemo, useState } from 'react';
import { ROLE_LABELS } from '@/server/auth/permissions';
import type { ManagedUser } from '@/server/repositories/users';
import { NoAccess } from '@/components/AppShell';
import { UserDialog } from '@/components/UserDialog';
import { Alert, Button, EmptyState, ErrorBlock, LoadingBlock, PageHeader, TextField, cx } from '@/components/ui';
import { useSession } from '@/lib/session';
import { useApi } from '@/lib/use-api';

type StatusFilter = 'active' | 'inactive' | 'all';

const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
const TD = 'px-3 py-3 align-top text-sm text-slate-800';

/** Hanya muncul kalau ada yang perlu ditindaklanjuti admin. */
function PasswordBadge({ user }: { user: ManagedUser }) {
  if (!user.isActive || !user.email) return null;
  if (!user.hasPassword) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-300">
        <span aria-hidden>!</span>Belum ada kata sandi
      </span>
    );
  }
  if (user.mustChangePassword) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-300">
        <span aria-hidden>…</span>Sandi sementara
      </span>
    );
  }
  return null;
}

function ActiveBadge({ active }: { active: boolean }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1',
        active ? 'bg-emerald-100 text-emerald-900 ring-emerald-300' : 'bg-slate-100 text-slate-700 ring-slate-300',
      )}
    >
      <span aria-hidden>{active ? '✓' : '–'}</span>
      {active ? 'Aktif' : 'Nonaktif'}
    </span>
  );
}

export default function UsersPage() {
  const { can, user: me } = useSession();
  const allowed = can('users:manage');
  const { state, reload } = useApi<{ users: ManagedUser[] }>(allowed ? '/api/users' : null);
  const [status, setStatus] = useState<StatusFilter>('active');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<{ user: ManagedUser | null } | null>(null);
  const [notice, setNotice] = useState('');

  const all = state.data?.users;
  const counts = useMemo(() => {
    const list = all ?? [];
    const active = list.filter(item => item.isActive).length;
    return { active, inactive: list.length - active, all: list.length };
  }, [all]);
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (all ?? []).filter(item => {
      if (status === 'active' && !item.isActive) return false;
      if (status === 'inactive' && item.isActive) return false;
      if (!query) return true;
      return item.displayName.toLowerCase().includes(query) || (item.email ?? '').includes(query);
    });
  }, [all, status, search]);

  if (!allowed) return <NoAccess>Halaman pengguna hanya untuk admin.</NoAccess>;

  const tabs: { value: StatusFilter; label: string }[] = [
    { value: 'active', label: `Aktif (${counts.active})` },
    { value: 'inactive', label: `Nonaktif (${counts.inactive})` },
    { value: 'all', label: `Semua (${counts.all})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pengguna"
        description="Atur siapa yang bisa masuk dan apa yang boleh mereka lakukan. Pengguna login dengan email dan kata sandi; buat kata sandi sementara lewat tombol Ubah."
        actions={
          <Button tone="primary" onClick={() => setOpen({ user: null })}>
            Tambah pengguna
          </Button>
        }
      />

      <div aria-live="polite">
        {notice && (
          <Alert
            tone="success"
            action={
              <Button tone="ghost" onClick={() => setNotice('')} className="self-start">
                Tutup
              </Button>
            }
          >
            {notice}
          </Alert>
        )}
      </div>

      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <div role="group" aria-label="Status akun" className="flex flex-wrap gap-2">
          {tabs.map(tab => (
            <button
              key={tab.value}
              type="button"
              aria-pressed={status === tab.value}
              onClick={() => setStatus(tab.value)}
              className={cx(
                'min-h-11 rounded-full border px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700',
                status === tab.value ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="max-w-md">
          <TextField label="Cari nama atau email" markOptional={false} type="search" value={search} onChange={event => setSearch(event.target.value)} />
        </div>
      </div>

      {state.status === 'error' && <ErrorBlock message={state.message} onRetry={reload} />}
      {!all && state.status === 'loading' && <LoadingBlock rows={5} />}

      {all && visible.length === 0 && (
        <EmptyState title={search.trim() ? 'Tidak ada pengguna yang cocok' : status === 'inactive' ? 'Tidak ada akun nonaktif' : 'Belum ada pengguna'}>
          {search.trim() ? 'Coba kata kunci lain, atau pilih status Semua.' : null}
        </EmptyState>
      )}

      {all && visible.length > 0 && (
        <div aria-busy={state.status === 'loading'} className="rounded-xl border border-slate-200 bg-white">
          {/* Layar sempit: kartu, supaya tombol Ubah tidak tersembunyi di tabel yang digeser. */}
          <ul className="divide-y divide-slate-100 md:hidden">
            {visible.map(item => (
              <li key={item.id} className="space-y-2 px-4 py-3 text-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">
                      {item.displayName}
                      {item.id === me.id && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-700">Kamu</span>}
                    </p>
                    <p className="break-all text-slate-600">{item.email ?? <span className="text-amber-800">Belum ada email, belum bisa login</span>}</p>
                  </div>
                  <Button onClick={() => setOpen({ user: item })} className="shrink-0">
                    Ubah<span className="sr-only"> {item.displayName}</span>
                  </Button>
                </div>
                <p className="flex flex-wrap items-center gap-2 text-slate-700">
                  <ActiveBadge active={item.isActive} />
                  <PasswordBadge user={item} />
                  {ROLE_LABELS[item.role]}
                  {item.organ && <span className="text-slate-500">· {item.organ.name}</span>}
                </p>
              </li>
            ))}
          </ul>
          <div className="relative hidden overflow-x-auto md:block">
            <table className="w-full min-w-[720px] divide-y divide-slate-200">
              <thead>
                <tr>
                  <th className={TH}>Nama · email</th>
                  <th className={TH}>Peran</th>
                  <th className={TH}>Organ</th>
                  <th className={TH}>Status</th>
                  <th className={TH}>
                    <span className="sr-only">Aksi</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map(item => (
                  <tr key={item.id}>
                    <td className={TD}>
                      <p className="font-medium">
                        {item.displayName}
                        {item.id === me.id && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-700">Kamu</span>}
                      </p>
                      <p className="break-all text-slate-600">{item.email ?? <span className="text-amber-800">Belum ada email, belum bisa login</span>}</p>
                    </td>
                    <td className={TD}>{ROLE_LABELS[item.role]}</td>
                    <td className={TD}>
                      {item.organ ? item.organ.name : <span className="text-slate-500">{item.role === 'finance' ? 'Semua organ' : '–'}</span>}
                    </td>
                    <td className={TD}>
                      <span className="flex flex-wrap gap-1.5">
                        <ActiveBadge active={item.isActive} />
                        <PasswordBadge user={item} />
                      </span>
                    </td>
                    <td className={`${TD} text-right`}>
                      <Button onClick={() => setOpen({ user: item })} className="whitespace-nowrap">
                        Ubah<span className="sr-only"> {item.displayName}</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {open && (
        <UserDialog
          // Dipasang ulang saat berpindah dari "tambah" ke "ubah" supaya isian dan status simpan mulai bersih.
          key={open.user?.id ?? 'baru'}
          user={open.user}
          onClose={() => setOpen(null)}
          onPasswordIssued={reload}
          onCreated={created => {
            setOpen({ user: created });
            setNotice(`${created.displayName} sudah ditambahkan. Buat kata sandi sementaranya di bagian Kata sandi.`);
            reload();
          }}
          onDone={message => {
            setOpen(null);
            setNotice(message);
            reload();
          }}
        />
      )}
    </div>
  );
}

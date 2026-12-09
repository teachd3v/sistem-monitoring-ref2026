'use client';

import Link from 'next/link';
import { NAV_ITEMS } from '@/components/AppShell';
import { PageHeader } from '@/components/ui';
import { ROLE_LABELS } from '@/server/auth/permissions';
import { formatDate } from '@/lib/format';
import { useSession } from '@/lib/session';

const DESCRIPTIONS: Record<string, string> = {
  '/dashboard': 'Capaian donasi terhadap target, per campaign dan organ, serta laporan event dan kemitraan.',
  '/validasi': 'Periksa transaksi dari rekening koran, lengkapi campaign-nya, lalu validasi.',
  '/upload': 'Unggah mutasi rekening koran (CSV atau Excel) untuk dicatat sebagai transaksi baru.',
  '/event': 'Laporkan event beserta foto dokumentasinya.',
  '/kemitraan': 'Laporkan kerja sama dengan mitra beserta dokumen kesepakatannya.',
  '/pengguna': 'Tambah pengguna, atur peran dan organnya, atau nonaktifkan akun.',
};

export default function HomePage() {
  const { user, reference, permissions, organName } = useSession();
  const items = NAV_ITEMS.filter(item => item.href !== '/' && item.permission && permissions.includes(item.permission));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Halo, ${user.displayName}`}
        description={
          <>
            Kamu masuk sebagai <strong>{ROLE_LABELS[user.role]}</strong>
            {user.organId ? ` untuk ${organName(user.organId)}` : ''}. Periode aktif: <strong>{reference.period.name}</strong> (
            {formatDate(reference.period.startsOn)} – {formatDate(reference.period.endsOn)}).
          </>
        }
      />
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map(item => (
          <li key={item.href}>
            <Link
              href={item.href}
              className="block h-full rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition-colors hover:border-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              <p className="font-semibold text-slate-900">{item.label} →</p>
              <p className="mt-1 text-sm text-slate-600">{DESCRIPTIONS[item.href]}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

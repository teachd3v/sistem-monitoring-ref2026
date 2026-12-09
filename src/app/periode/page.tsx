'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Period } from '@/server/repositories/periods';
import type { PeriodSummary } from '@/server/services/periods';
import { NoAccess } from '@/components/AppShell';
import { PeriodDialog } from '@/components/PeriodDialog';
import { Alert, Button, EmptyState, ErrorBlock, LoadingBlock, PageHeader } from '@/components/ui';
import { formatDate, formatRupiah } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useApi } from '@/lib/use-api';

export default function PeriodsPage() {
  const { can } = useSession();
  const allowed = can('periods:manage');
  const { state, reload } = useApi<{ periods: PeriodSummary[] }>(allowed ? '/api/periods' : null);
  const [open, setOpen] = useState<{ period: Period | null } | null>(null);
  const [notice, setNotice] = useState('');

  if (!allowed) return <NoAccess>Halaman periode hanya untuk admin.</NoAccess>;
  const periods = state.data?.periods;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Periode"
        description="Setiap periode acara punya nama, tanggal, target, logo, dan favicon sendiri. Logo dan favicon periode aktif tampil di seluruh aplikasi."
        actions={
          <Button tone="primary" onClick={() => setOpen({ period: null })}>
            Tambah periode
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

      {state.status === 'loading' && !periods && <LoadingBlock label="Memuat periode…" />}
      {state.status === 'error' && !periods && <ErrorBlock message={state.message} onRetry={reload} />}
      {periods && periods.length === 0 && (
        <EmptyState title="Belum ada periode">
          <Button tone="primary" onClick={() => setOpen({ period: null })} className="mt-3">
            Tambah periode
          </Button>
        </EmptyState>
      )}
      {periods && periods.length > 0 && (
        <ul className="grid gap-4 md:grid-cols-2">
          {periods.map(period => (
            <li key={period.id} className="flex flex-wrap items-start gap-4 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex h-16 w-28 shrink-0 items-center justify-center rounded-lg bg-slate-50 p-2 ring-1 ring-slate-200">
                {period.logoUrl ? (
                  <img src={period.logoUrl} alt="" className="max-h-12 w-auto max-w-24 object-contain" />
                ) : (
                  <span className="text-xs text-slate-600">Belum ada logo</span>
                )}
              </div>
              <div className="min-w-48 flex-1 space-y-1 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{period.name}</span>
                  {period.isActive && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-300">
                      <span aria-hidden>✓</span>Aktif
                    </span>
                  )}
                </p>
                <p className="font-mono text-xs text-slate-600">{period.code}</p>
                <p className="text-slate-700">
                  {formatDate(period.startsOn)} – {formatDate(period.endsOn)}
                </p>
                <p className="text-slate-700">Target {formatRupiah(period.targetAmount)}</p>
                <p className={period.campaignCount > 0 ? 'text-slate-700' : 'text-amber-900'}>
                  {period.campaignCount > 0 ? `${period.campaignCount} campaign aktif` : '! Belum ada campaign'}
                  {' · '}
                  {period.targetCount > 0 ? `${period.targetCount} target mingguan` : 'belum ada target mingguan'}
                </p>
                {!period.faviconUrl && <p className="text-slate-600">Favicon: bawaan aplikasi</p>}
              </div>
              <div className="flex w-full flex-wrap gap-2 border-t border-slate-100 pt-3">
                <Link
                  href={`/periode/${encodeURIComponent(period.id)}`}
                  className="inline-flex min-h-11 items-center justify-center rounded-lg border border-transparent bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
                >
                  Kelola campaign & target<span className="sr-only"> {period.name}</span>
                </Link>
                <Button onClick={() => setOpen({ period })}>
                  Ubah<span className="sr-only"> {period.name}</span>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <PeriodDialog
          // Dipasang ulang saat berpindah dari "tambah" ke "ubah" supaya isian mulai bersih.
          key={open.period?.id ?? 'baru'}
          period={open.period}
          onClose={() => setOpen(null)}
          onSaved={(period, message, close) => {
            setOpen(close ? null : { period });
            setNotice(message);
            reload();
          }}
        />
      )}
    </div>
  );
}

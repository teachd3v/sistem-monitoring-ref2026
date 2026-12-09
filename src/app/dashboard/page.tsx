'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Dashboard } from '@/server/services/dashboard';
import { NoAccess } from '@/components/AppShell';
import { EventTable, PartnershipTable } from '@/components/activities';
import { ChartOrTable, DailyChart, RankedBars, WeeklyTargetChart } from '@/components/charts';
import { Alert, Button, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Section, SelectField, StatusBadge, TextField } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { downloadPeriodExcel } from '@/lib/export-excel';
import { formatDate, formatNumber, formatPercent, formatRupiah } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useApi } from '@/lib/use-api';

interface Filters {
  period: string;
  from: string;
  to: string;
  campaign: string;
  organ: string;
}

const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
const TD = 'px-3 py-2 text-sm text-slate-800';
const NUM = 'px-3 py-2 text-right text-sm tabular text-slate-900';

function StatTile({ label, value, detail, children }: { label: string; value: string; detail?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs print:shadow-none">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular text-slate-900">{value}</p>
      {detail && <div className="mt-1 text-sm text-slate-600">{detail}</div>}
      {children}
    </div>
  );
}

function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(100, percent)}
      aria-valuetext={formatPercent(percent)}
      className="mt-3 h-2 rounded-full bg-slate-100"
    >
      <div className="h-2 rounded-full bg-emerald-700" style={{ width: `${Math.min(100, percent)}%` }} />
    </div>
  );
}

export default function DashboardPage() {
  const session = useSession();
  const { reference, user } = session;
  const initial: Filters = { period: reference.period.code, from: '', to: '', campaign: '', organ: '' };
  const [filters, setFilters] = useState<Filters>(initial);
  const [exporting, setExporting] = useState<{ status: 'idle' | 'busy' } | { status: 'error'; message: string }>({ status: 'idle' });
  const { state, reload } = useApi<Dashboard>(session.can('dashboard:read') ? '/api/dashboard' : null, { ...filters });

  if (!session.can('dashboard:read')) return <NoAccess />;

  const set = (key: keyof Filters) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFilters(current => ({ ...current, [key]: event.target.value, ...(key === 'period' ? { campaign: '', from: '', to: '' } : {}) }));
  const isFiltered = filters.from || filters.to || filters.campaign || filters.organ || filters.period !== initial.period;
  const viewingOtherPeriod = filters.period !== reference.period.code;
  const data = state.data;

  async function exportExcel() {
    setExporting({ status: 'busy' });
    try {
      await downloadPeriodExcel(filters.period);
      setExporting({ status: 'idle' });
    } catch (error) {
      setExporting({ status: 'error', message: errorMessage(error) });
    }
  }

  const scopedOrgan = user.role === 'viewer' && user.organId;

  return (
    <div className="space-y-6">
      <PageHeader
        title={data ? `Dashboard ${data.period.name}` : 'Dashboard'}
        description={
          data ? `${formatDate(data.period.startsOn)} – ${formatDate(data.period.endsOn)}. Angka donasi hanya menghitung transaksi yang sudah tervalidasi.` : undefined
        }
        actions={
          <>
            <Button onClick={exportExcel} busy={exporting.status === 'busy'} busyLabel="Menyiapkan file…">
              Unduh Excel
            </Button>
            <Button onClick={() => window.print()}>Cetak atau simpan PDF</Button>
          </>
        }
      />

      {exporting.status === 'error' && (
        <Alert tone="error" title="File Excel gagal dibuat">
          {exporting.message}
        </Alert>
      )}

      <form
        aria-label="Filter dashboard"
        onSubmit={event => event.preventDefault()}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6 print:hidden"
      >
        <SelectField label="Periode" markOptional={false} value={filters.period} onChange={set('period')} options={reference.periods.map(period => ({ value: period.code, label: period.name }))} />
        <TextField label="Dari tanggal" markOptional={false} type="date" value={filters.from} onChange={set('from')} max={filters.to || undefined} />
        <TextField label="Sampai tanggal" markOptional={false} type="date" value={filters.to} onChange={set('to')} min={filters.from || undefined} />
        <SelectField
          label="Campaign"
          markOptional={false}
          value={filters.campaign}
          onChange={set('campaign')}
          placeholder="Semua campaign"
          disabled={viewingOtherPeriod}
          hint={viewingOtherPeriod ? 'Pilihan campaign hanya untuk periode aktif.' : undefined}
          options={reference.campaigns.map(campaign => ({ value: campaign.id, label: campaign.name }))}
        />
        {!scopedOrgan && (
          <SelectField
            label="Organ program"
            markOptional={false}
            value={filters.organ}
            onChange={set('organ')}
            placeholder="Semua organ"
            options={reference.organs.map(organ => ({ value: organ.id, label: organ.name }))}
          />
        )}
        <div className="flex items-end">
          <Button onClick={() => setFilters(initial)} disabled={!isFiltered} className="w-full">
            Hapus filter
          </Button>
        </div>
      </form>

      {state.status === 'error' && <ErrorBlock message={state.message} onRetry={reload} />}
      {!data && state.status === 'loading' && <LoadingBlock rows={6} />}

      {data && (
        <div aria-busy={state.status === 'loading'} className="space-y-6">
          <span className="sr-only" role="status">
            {state.status === 'loading' ? 'Memperbarui dashboard…' : ''}
          </span>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile
              label="Donasi terkumpul"
              value={formatRupiah(data.summary.validatedAmount)}
              detail={`${formatPercent(data.summary.progressPercent)} dari target ${formatRupiah(data.summary.targetAmount)}`}
            >
              <ProgressBar percent={data.summary.progressPercent} label="Capaian target periode" />
            </StatTile>
            <StatTile
              label="Donasi uang"
              value={formatRupiah(data.summary.cashAmount)}
              detail={`Ditambah barang senilai ${formatRupiah(data.summary.goodsAmount)}`}
            />
            <StatTile label="Donatur" value={formatNumber(data.summary.donorCount)} detail={`${formatNumber(data.summary.transactionCount)} transaksi tervalidasi`} />
            <StatTile
              label="Belum divalidasi"
              value={formatNumber(data.status.pending + data.status.review)}
              detail={
                session.can('transactions:read') && data.status.pending + data.status.review > 0 ? (
                  <Link href="/validasi" className="font-medium text-emerald-800 underline print:no-underline">
                    Buka daftar transaksi
                  </Link>
                ) : (
                  'Semua transaksi sudah diperiksa'
                )
              }
            />
          </div>

          {data.status.total === 0 ? (
            <EmptyState title="Belum ada transaksi untuk filter ini">
              {isFiltered ? 'Coba ubah atau hapus filter.' : 'Transaksi muncul setelah rekening koran diunggah.'}
            </EmptyState>
          ) : (
            <>
              <Section title="Capaian per pekan" description="Akumulasi donasi tervalidasi dibanding target kumulatif tiap pekan">
                {data.weekly.length === 0 ? (
                  <EmptyState title="Target pekanan belum diatur untuk periode ini" />
                ) : (
                  <ChartOrTable
                    label="capaian per pekan"
                    chart={<WeeklyTargetChart data={data.weekly} lastDataDay={data.daily.at(-1)?.date ?? null} />}
                    table={
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[520px]">
                          <thead>
                            <tr>
                              <th className={TH}>Pekan</th>
                              <th className={TH}>Sampai</th>
                              <th className={`${TH} text-right`}>Terkumpul</th>
                              <th className={`${TH} text-right`}>Target</th>
                              <th className={`${TH} text-right`}>Capaian</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {data.weekly.map(week => (
                              <tr key={week.label}>
                                <td className={TD}>{week.label}</td>
                                <td className={TD}>{formatDate(week.endsOn)}</td>
                                <td className={NUM}>{formatRupiah(week.cumulativeAmount)}</td>
                                <td className={NUM}>{formatRupiah(week.cumulativeTarget)}</td>
                                <td className={NUM}>{formatPercent(week.achievedPercent)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    }
                  />
                )}
              </Section>

              <Section title="Donasi harian" description="Jumlah donasi tervalidasi per tanggal transaksi">
                {data.daily.length === 0 ? (
                  <EmptyState title="Belum ada donasi tervalidasi" />
                ) : (
                  <ChartOrTable
                    label="donasi harian"
                    chart={<DailyChart data={data.daily} />}
                    table={
                      <div className="max-h-80 overflow-y-auto">
                        <table className="w-full">
                          <thead className="sticky top-0 bg-white">
                            <tr>
                              <th className={TH}>Tanggal</th>
                              <th className={`${TH} text-right`}>Transaksi</th>
                              <th className={`${TH} text-right`}>Terkumpul</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {data.daily.map(day => (
                              <tr key={day.date}>
                                <td className={TD}>{formatDate(day.date)}</td>
                                <td className={NUM}>{formatNumber(day.count)}</td>
                                <td className={NUM}>{formatRupiah(day.amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    }
                  />
                )}
              </Section>

              <div className="grid gap-6 lg:grid-cols-2">
                <Section title="Per campaign">
                  {data.byCampaign.length === 0 ? (
                    <EmptyState title="Belum ada donasi tervalidasi" />
                  ) : (
                    <RankedBars label="Donasi per campaign" items={data.byCampaign.map(item => ({ name: item.campaignName, amount: item.amount, count: item.count }))} />
                  )}
                </Section>
                <Section title="Per organ program">
                  {data.byProgramOrgan.length === 0 ? (
                    <EmptyState title="Belum ada donasi tervalidasi" />
                  ) : (
                    <RankedBars label="Donasi per organ program" items={data.byProgramOrgan.map(item => ({ name: item.organName, amount: item.amount, count: item.count }))} />
                  )}
                </Section>
              </div>

              <div className="grid gap-6 xl:grid-cols-2">
                <Section title="Status validasi per organ sumber" description="Organ sumber adalah organ yang mengunggah rekening koran">
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[480px]">
                      <thead>
                        <tr>
                          <th className={TH}>Organ</th>
                          {(['pending', 'review', 'validated', 'rejected'] as const).map(status => (
                            <th key={status} className={`${TH} text-right`}>
                              <StatusBadge status={status} />
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.status.bySourceOrgan.map(row => (
                          <tr key={row.organId}>
                            <td className={TD}>{row.organName}</td>
                            <td className={NUM}>{formatNumber(row.pending)}</td>
                            <td className={NUM}>{formatNumber(row.review)}</td>
                            <td className={NUM}>{formatNumber(row.validated)}</td>
                            <td className={NUM}>{formatNumber(row.rejected)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Section>
                <Section title="Donatur terbesar" description="10 donatur dengan total donasi tervalidasi terbesar">
                  {data.topDonors.length === 0 ? (
                    <EmptyState title="Belum ada donasi tervalidasi" />
                  ) : (
                    <table className="w-full">
                      <thead>
                        <tr>
                          <th className={TH}>Donatur</th>
                          <th className={`${TH} text-right`}>Transaksi</th>
                          <th className={`${TH} text-right`}>Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.topDonors.map((donor, index) => (
                          <tr key={`${donor.name}-${index}`}>
                            <td className={TD}>{donor.name}</td>
                            <td className={NUM}>{formatNumber(donor.count)}</td>
                            <td className={NUM}>{formatRupiah(donor.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </Section>
              </div>
            </>
          )}

          {session.can('activities:read') && (
            <>
              <Section title="Event">
                <EventTable period={filters.period} organ={filters.organ || null} />
              </Section>
              <Section title="Kemitraan">
                <PartnershipTable period={filters.period} organ={filters.organ || null} />
              </Section>
            </>
          )}
        </div>
      )}
    </div>
  );
}

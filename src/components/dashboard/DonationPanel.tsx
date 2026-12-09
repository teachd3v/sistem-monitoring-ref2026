'use client';

import Link from 'next/link';
import type { Dashboard } from '@/server/services/dashboard';
import { ChartOrTable, DailyChart, RankedBars, WeeklyTargetChart } from '@/components/charts';
import { EmptyState, ErrorBlock, LoadingBlock, Section, StatusBadge } from '@/components/ui';
import { formatDate, formatNumber, formatPercent, formatRupiah } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useApi } from '@/lib/use-api';
import { BusyStatus, NUM, ProgressBar, StatTile, TD, TH } from './parts';

export interface DonationFilters {
  period: string;
  from: string;
  to: string;
  campaign: string;
  organ: string;
}

export function DonationPanel({ filters, isFiltered }: { filters: DonationFilters; isFiltered: boolean }) {
  const session = useSession();
  const { state, reload } = useApi<Dashboard>('/api/dashboard', { ...filters });
  const data = state.data;

  if (state.status === 'error') return <ErrorBlock message={state.message} onRetry={reload} />;
  if (!data) return <LoadingBlock rows={6} />;

  return (
    <div aria-busy={state.status === 'loading'} className="space-y-6">
      <BusyStatus busy={state.status === 'loading'} label="Memperbarui data donasi…" />
      <p className="text-sm text-slate-600">Angka donasi hanya menghitung transaksi yang sudah tervalidasi.</p>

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
                <RankedBars label="Donasi per campaign" items={data.byCampaign.map(item => ({ name: item.campaignName, value: item.amount, detail: `${formatNumber(item.count)} transaksi` }))} />
              )}
            </Section>
            <Section title="Per organ program">
              {data.byProgramOrgan.length === 0 ? (
                <EmptyState title="Belum ada donasi tervalidasi" />
              ) : (
                <RankedBars label="Donasi per organ program" items={data.byProgramOrgan.map(item => ({ name: item.organName, value: item.amount, detail: `${formatNumber(item.count)} transaksi` }))} />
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
    </div>
  );
}

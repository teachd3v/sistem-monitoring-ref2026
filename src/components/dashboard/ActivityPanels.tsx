'use client';

import type { EventStats, PartnershipStats } from '@/server/services/activity-stats';
import { EventTable, PartnershipTable, type ActivityFilters } from '@/components/activities';
import { ChartOrTable, RankedBars, WeeklyCountChart, type WeeklyCountPoint } from '@/components/charts';
import { EmptyState, ErrorBlock, LoadingBlock, Section } from '@/components/ui';
import { formatDayMonth, formatNumber, formatPercent } from '@/lib/format';
import { useApi } from '@/lib/use-api';
import { BusyStatus, NUM, ProgressBar, StatTile, TD, TH } from './parts';

function WeeklyTable({ data, unit }: { data: WeeklyCountPoint[]; unit: string }) {
  const withParticipants = data.some(week => week.participants !== undefined);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px]">
        <thead>
          <tr>
            <th className={TH}>Pekan</th>
            <th className={TH}>Tanggal</th>
            <th className={`${TH} text-right`}>{unit}</th>
            {withParticipants && <th className={`${TH} text-right`}>Peserta</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data.map(week => (
            <tr key={week.startsOn}>
              <td className={TD}>{week.label}</td>
              <td className={TD}>
                {formatDayMonth(week.startsOn)}–{formatDayMonth(week.endsOn)}
              </td>
              <td className={NUM}>{formatNumber(week.count)}</td>
              {withParticipants && <td className={NUM}>{formatNumber(week.participants ?? 0)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const statsParams = (filters: ActivityFilters) => ({ period: filters.period, organ: filters.organ, from: filters.from, to: filters.to });

export function EventPanel({ filters, isFiltered }: { filters: ActivityFilters; isFiltered: boolean }) {
  const { state, reload } = useApi<EventStats>('/api/dashboard/events', statsParams(filters));
  const data = state.data;

  if (state.status === 'error') return <ErrorBlock message={state.message} onRetry={reload} />;
  if (!data) return <LoadingBlock rows={6} />;
  const { summary } = data;

  return (
    <div aria-busy={state.status === 'loading'} className="space-y-6">
      <BusyStatus busy={state.status === 'loading'} label="Memperbarui data event…" />
      {summary.total === 0 ? (
        <EmptyState title="Belum ada event untuk filter ini">
          {isFiltered ? 'Coba ubah atau hapus filter.' : 'Event yang dilaporkan lewat menu Lapor event akan muncul di sini.'}
        </EmptyState>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Event terlaksana" value={formatNumber(summary.total)} />
            <StatTile
              label="Total peserta"
              value={formatNumber(summary.participants)}
              detail={`Dari ${formatNumber(summary.withParticipantCount)} event yang mencantumkan angka peserta`}
            />
            <StatTile label="Organ penyelenggara" value={formatNumber(summary.organs)} />
            <StatTile
              label="Punya dokumentasi"
              value={formatPercent(summary.documentationPercent)}
              detail={`${formatNumber(summary.withDocumentation)} dari ${formatNumber(summary.total)} event`}
            >
              <ProgressBar percent={summary.documentationPercent} label="Event yang punya dokumentasi" />
            </StatTile>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Event per pekan" description="Dihitung per 7 hari sejak awal periode">
              <ChartOrTable
                label="event per pekan"
                chart={<WeeklyCountChart data={data.weekly} unit="event" label="Grafik batang jumlah event per pekan" />}
                table={<WeeklyTable data={data.weekly} unit="Event" />}
              />
            </Section>
            <Section title="Per organ" description="Jumlah event dan peserta tiap organ">
              <RankedBars
                label="Event per organ"
                formatValue={value => `${formatNumber(value)} event`}
                items={data.byOrgan.map(row => ({ name: row.organName, value: row.count, detail: `${formatNumber(row.participants)} peserta` }))}
              />
            </Section>
          </div>
        </>
      )}

      <Section title="Daftar event">
        <EventTable filters={filters} />
      </Section>
    </div>
  );
}

export function PartnershipPanel({ filters, isFiltered }: { filters: ActivityFilters; isFiltered: boolean }) {
  const { state, reload } = useApi<PartnershipStats>('/api/dashboard/partnerships', statsParams(filters));
  const data = state.data;

  if (state.status === 'error') return <ErrorBlock message={state.message} onRetry={reload} />;
  if (!data) return <LoadingBlock rows={6} />;
  const { summary } = data;
  const missingAgreement = summary.total - summary.withAgreement;

  return (
    <div aria-busy={state.status === 'loading'} className="space-y-6">
      <BusyStatus busy={state.status === 'loading'} label="Memperbarui data kemitraan…" />
      {summary.total === 0 ? (
        <EmptyState title="Belum ada kemitraan untuk filter ini">
          {isFiltered ? 'Coba ubah atau hapus filter.' : 'Kemitraan yang dilaporkan lewat menu Lapor kemitraan akan muncul di sini.'}
        </EmptyState>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatTile label="Kemitraan" value={formatNumber(summary.total)} />
            <StatTile label="Organ yang bermitra" value={formatNumber(summary.organs)} />
            <StatTile
              label="Punya dokumen kerja sama"
              value={formatPercent(summary.agreementPercent)}
              detail={
                missingAgreement > 0 ? (
                  <span className="font-medium text-amber-800">
                    <span aria-hidden>⚠ </span>
                    {formatNumber(missingAgreement)} kemitraan belum mengunggah dokumen kerja sama
                  </span>
                ) : (
                  'Semua kemitraan sudah punya dokumen kerja sama'
                )
              }
            >
              <ProgressBar percent={summary.agreementPercent} label="Kemitraan yang punya dokumen kerja sama" />
            </StatTile>
            <StatTile
              label="Punya dokumentasi"
              value={formatPercent(summary.documentationPercent)}
              detail={`${formatNumber(summary.withDocumentation)} dari ${formatNumber(summary.total)} kemitraan`}
            >
              <ProgressBar percent={summary.documentationPercent} label="Kemitraan yang punya dokumentasi" />
            </StatTile>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Section title="Kemitraan per pekan" description="Menurut tanggal kesepakatan, per 7 hari sejak awal periode">
              <ChartOrTable
                label="kemitraan per pekan"
                chart={<WeeklyCountChart data={data.weekly} unit="kemitraan" label="Grafik batang jumlah kemitraan per pekan" />}
                table={<WeeklyTable data={data.weekly} unit="Kemitraan" />}
              />
            </Section>
            <Section title="Per organ" description="Jumlah kemitraan tiap organ">
              <RankedBars
                label="Kemitraan per organ"
                formatValue={value => `${formatNumber(value)} kemitraan`}
                items={data.byOrgan.map(row => ({ name: row.organName, value: row.count }))}
              />
            </Section>
          </div>
        </>
      )}

      <Section title="Daftar kemitraan">
        <PartnershipTable filters={filters} />
      </Section>
    </div>
  );
}

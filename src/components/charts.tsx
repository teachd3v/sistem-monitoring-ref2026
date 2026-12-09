'use client';

import { useId, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import { formatCompactRupiah, formatDate, formatDayMonth, formatNumber, formatPercent, formatRupiah } from '@/lib/format';

// Peran warna dari panduan dataviz (palet referensi, mode terang).
const SERIES_1 = '#257de0';
const REFERENCE = '#666666';
const GRID = '#e5e7eb';
const AXIS_TEXT = '#475569';

/** Tombol untuk berganti antara grafik dan tabel: tabel adalah tampilan aksesibel dari data yang sama. */
export function ChartOrTable({ chart, table, label }: { chart: React.ReactNode; table: React.ReactNode; label: string }) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const id = useId();
  return (
    <div>
      <div
        role="group"
        aria-label={`Tampilan ${label}`}
        className="mb-3 inline-flex rounded-lg border border-slate-300 p-0.5 text-sm print:hidden"
      >
        {(['chart', 'table'] as const).map(option => (
          <button
            key={option}
            type="button"
            aria-pressed={view === option}
            aria-controls={id}
            onClick={() => setView(option)}
            className={
              'min-h-11 rounded-md px-3 py-1 font-medium focus-visible:outline-2 focus-visible:outline-emerald-700 lg:min-h-8 ' +
              (view === option ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100')
            }
          >
            {option === 'chart' ? 'Grafik' : 'Tabel'}
          </button>
        ))}
      </div>
      <div id={id}>
        {/* Saat dicetak, tampilkan grafik; tabel tetap ada untuk pembaca layar lewat tombol. */}
        {view === 'chart' ? chart : table}
      </div>
    </div>
  );
}

function TooltipBox({ title, rows }: { title: string; rows: { label: string; value: string; swatch?: 'line' | 'dash' }[] }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-semibold text-slate-900">{title}</p>
      {rows.map(row => (
        <p key={row.label} className="flex items-center gap-2 text-slate-700">
          {row.swatch && (
            <span
              aria-hidden
              className="inline-block w-4 border-t-2"
              style={{
                borderColor: row.swatch === 'line' ? SERIES_1 : REFERENCE,
                borderStyle: row.swatch === 'dash' ? 'dashed' : 'solid',
              }}
            />
          )}
          <span>{row.label}</span>
          <span className="ml-auto pl-3 font-semibold tabular text-slate-900">{row.value}</span>
        </p>
      ))}
    </div>
  );
}

/* ---------- Capaian kumulatif per pekan vs target ---------- */

export interface WeeklyPoint {
  label: string;
  startsOn: string;
  endsOn: string;
  cumulativeAmount: number;
  cumulativeTarget: number;
  achievedPercent: number;
}

export function WeeklyTargetChart({ data, lastDataDay }: { data: WeeklyPoint[]; lastDataDay: string | null }) {
  // Pekan yang belum dimulai tidak digambar sebagai capaian 0, cukup targetnya.
  const points = data.map(point => ({
    ...point,
    actual: lastDataDay !== null && point.startsOn > lastDataDay ? null : point.cumulativeAmount,
  }));

  const renderTooltip = ({ active, payload }: TooltipContentProps<number, string>) => {
    if (!active || !payload?.length) return null;
    const point = payload[0].payload as (typeof points)[number];
    return (
      <TooltipBox
        title={`${point.label} (s.d. ${formatDate(point.endsOn)})`}
        rows={[
          ...(point.actual === null
            ? []
            : [
                {
                  label: 'Terkumpul',
                  value: formatRupiah(point.cumulativeAmount),
                  swatch: 'line' as const,
                },
              ]),
          {
            label: 'Target',
            value: formatRupiah(point.cumulativeTarget),
            swatch: 'dash' as const,
          },
          ...(point.actual === null
            ? []
            : [
                {
                  label: 'Capaian',
                  value: formatPercent(point.achievedPercent),
                },
              ]),
        ]}
      />
    );
  };

  return (
    <div>
      <ul className="mb-2 flex flex-wrap gap-4 text-xs text-slate-700" aria-label="Keterangan grafik">
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block w-5 border-t-2" style={{ borderColor: SERIES_1 }} />
          Terkumpul (kumulatif)
        </li>
        <li className="flex items-center gap-2">
          <span aria-hidden className="inline-block w-5 border-t-2 border-dashed" style={{ borderColor: REFERENCE }} />
          Target (kumulatif)
        </li>
      </ul>
      <div
        className="h-72"
        role="img"
        aria-label="Grafik capaian kumulatif per pekan dibanding target. Lihat tampilan tabel untuk angka lengkap."
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" tick={{ fill: AXIS_TEXT, fontSize: 12 }} tickLine={false} axisLine={{ stroke: GRID }} />
            <YAxis
              tickFormatter={formatCompactRupiah}
              tick={{ fill: AXIS_TEXT, fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              width={72}
            />
            <Tooltip content={renderTooltip} cursor={{ stroke: '#94a3b8', strokeWidth: 1 }} />
            <Line
              type="linear"
              dataKey="cumulativeTarget"
              stroke={REFERENCE}
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
            <Line
              type="linear"
              dataKey="actual"
              stroke={SERIES_1}
              strokeWidth={2}
              dot={{ r: 4, fill: SERIES_1, stroke: '#fff', strokeWidth: 2 }}
              activeDot={{ r: 6, stroke: '#fff', strokeWidth: 2 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ---------- Donasi harian ---------- */

export function DailyChart({ data }: { data: { date: string; amount: number; count: number }[] }) {
  const renderTooltip = ({ active, payload }: TooltipContentProps<number, string>) => {
    if (!active || !payload?.length) return null;
    const point = payload[0].payload as (typeof data)[number];
    return (
      <TooltipBox
        title={formatDate(point.date)}
        rows={[
          { label: 'Terkumpul', value: formatRupiah(point.amount) },
          { label: 'Transaksi', value: formatNumber(point.count) },
        ]}
      />
    );
  };
  return (
    <div className="h-64" role="img" aria-label="Grafik batang donasi tervalidasi per hari. Lihat tampilan tabel untuk angka lengkap.">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barCategoryGap={2}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={formatDayMonth}
            tick={{ fill: AXIS_TEXT, fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: GRID }}
            minTickGap={24}
          />
          <YAxis
            tickFormatter={formatCompactRupiah}
            tick={{ fill: AXIS_TEXT, fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={72}
          />
          <Tooltip content={renderTooltip} cursor={{ fill: '#f1f5f9' }} />
          <Bar dataKey="amount" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ---------- Jumlah kegiatan per pekan (event, kemitraan) ---------- */

export interface WeeklyCountPoint {
  label: string;
  startsOn: string;
  endsOn: string;
  count: number;
  participants?: number;
}

export function WeeklyCountChart({ data, unit, label }: { data: WeeklyCountPoint[]; unit: string; label: string }) {
  const renderTooltip = ({ active, payload }: TooltipContentProps<number, string>) => {
    if (!active || !payload?.length) return null;
    const point = payload[0].payload as WeeklyCountPoint;
    return (
      <TooltipBox
        title={`${point.label} · ${formatDayMonth(point.startsOn)}–${formatDayMonth(point.endsOn)}`}
        rows={[
          { label: unit[0].toUpperCase() + unit.slice(1), value: formatNumber(point.count) },
          ...(point.participants !== undefined ? [{ label: 'Peserta', value: formatNumber(point.participants) }] : []),
        ]}
      />
    );
  };
  return (
    <div className="h-64" role="img" aria-label={`${label}. Lihat tampilan tabel untuk angka lengkap.`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap={4}>
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis
            dataKey="label"
            tickFormatter={(value: string) => value.replace('Pekan ', 'P')}
            tick={{ fill: AXIS_TEXT, fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: GRID }}
            interval={0}
          />
          <YAxis allowDecimals={false} tickFormatter={formatNumber} tick={{ fill: AXIS_TEXT, fontSize: 12 }} tickLine={false} axisLine={false} width={40} />
          <Tooltip content={renderTooltip} cursor={{ fill: '#f1f5f9' }} />
          <Bar dataKey="count" fill={SERIES_1} radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ---------- Peringkat (campaign, organ) ---------- */

/**
 * Batang horizontal dari HTML biasa: setiap baris punya nama, nilai, dan porsi,
 * jadi bisa dibaca tanpa warna dan tetap rapi di layar sempit.
 */
export function RankedBars({
  items,
  label,
  limit = 8,
  formatValue = formatRupiah,
}: {
  items: { name: string; value: number; detail?: string }[];
  label: string;
  limit?: number;
  /** Format nilai utama; bawaan rupiah. */
  formatValue?: (value: number) => string;
}) {
  const [expanded, setExpanded] = useState(false);
  const max = Math.max(...items.map(item => item.value), 1);
  const total = items.reduce((sum, item) => sum + item.value, 0);
  const visible = expanded ? items : items.slice(0, limit);
  const share = (value: number) => {
    const percent = total > 0 ? Math.round((value / total) * 1000) / 10 : 0;
    return percent === 0 && value > 0 ? '<0,1%' : formatPercent(percent);
  };
  return (
    <div>
      <ol className="space-y-3" aria-label={label}>
        {visible.map(item => (
          <li key={item.name}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate font-medium text-slate-800" title={item.name}>
                {item.name}
              </span>
              <span className="shrink-0 tabular text-slate-900">
                <span className="font-semibold">{formatValue(item.value)}</span>
                <span className="text-slate-500"> · {share(item.value)}</span>
              </span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-slate-100" aria-hidden>
              <div
                className="h-2 rounded-full"
                style={{
                  width: `${(item.value / max) * 100}%`,
                  background: SERIES_1,
                }}
              />
            </div>
            {item.detail && <p className="mt-0.5 text-xs text-slate-500">{item.detail}</p>}
          </li>
        ))}
      </ol>
      {items.length > limit && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
          className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-emerald-800 underline hover:no-underline focus-visible:outline-2 focus-visible:outline-emerald-700 print:hidden"
        >
          {expanded ? 'Tampilkan lebih sedikit' : `Tampilkan semua (${items.length})`}
        </button>
      )}
    </div>
  );
}

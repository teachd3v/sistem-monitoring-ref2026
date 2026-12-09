import { formatPercent } from '@/lib/format';

export const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
export const TD = 'px-3 py-2 text-sm text-slate-800';
export const NUM = 'px-3 py-2 text-right text-sm tabular text-slate-900';

export function StatTile({ label, value, detail, children }: { label: string; value: string; detail?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs print:shadow-none">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular text-slate-900">{value}</p>
      {detail && <div className="mt-1 text-sm text-slate-600">{detail}</div>}
      {children}
    </div>
  );
}

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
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

/** Pengumuman untuk pembaca layar saat data panel dimuat ulang karena filter berubah. */
export function BusyStatus({ busy, label }: { busy: boolean; label: string }) {
  return (
    <span className="sr-only" role="status">
      {busy ? label : ''}
    </span>
  );
}

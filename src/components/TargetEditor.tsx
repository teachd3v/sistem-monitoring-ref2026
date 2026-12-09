'use client';

import { useState } from 'react';
import type { Period, PeriodTarget } from '@/server/repositories/periods';
import { ApiError, apiPost, errorMessage } from '@/lib/api';
import { formatRupiah } from '@/lib/format';
import { Alert, Button, cx } from './ui';

interface Row {
  key: number;
  label: string;
  startsOn: string;
  endsOn: string;
  cumulativeTarget: string;
}

type Status = { kind: 'idle' } | { kind: 'busy' } | { kind: 'saved' } | { kind: 'error'; message: string; fields: Record<string, string> };

const DAY_MS = 86_400_000;
const toDate = (value: string) => Date.parse(`${value}T00:00:00Z`);
const fromDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);

let nextKey = 0;
const row = (target: Omit<Row, 'key'>): Row => ({ key: ++nextKey, ...target });

/**
 * Pekan 7 hari dari tanggal mulai periode, pekan terakhir dipotong di tanggal selesai.
 * Target kumulatif naik rata sampai target periode, dibulatkan ke ribuan.
 */
export function weeklyTargets(period: Pick<Period, 'startsOn' | 'endsOn' | 'targetAmount'>): Omit<Row, 'key'>[] {
  const start = toDate(period.startsOn);
  const end = toDate(period.endsOn);
  const totalDays = Math.round((end - start) / DAY_MS) + 1;
  const rows: Omit<Row, 'key'>[] = [];
  for (let from = start, week = 1; from <= end; from += 7 * DAY_MS, week++) {
    const to = Math.min(from + 6 * DAY_MS, end);
    const elapsed = Math.round((to - start) / DAY_MS) + 1;
    const target = to === end ? period.targetAmount : Math.round((period.targetAmount * elapsed) / totalDays / 1000) * 1000;
    rows.push({ label: `Pekan ${week}`, startsOn: fromDate(from), endsOn: fromDate(to), cumulativeTarget: String(target) });
  }
  return rows;
}

const CELL_INPUT =
  'min-h-11 w-full rounded-lg border bg-white px-2 py-2 text-sm text-slate-900 shadow-xs focus:outline-2 focus:outline-offset-1 focus:outline-emerald-700';

export function TargetEditor({ period, targets, onSaved }: { period: Period; targets: PeriodTarget[]; onSaved: () => void }) {
  const [rows, setRows] = useState<Row[]>(() => targets.map(target => row({ ...target, cumulativeTarget: String(target.cumulativeTarget) })));
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [dirty, setDirty] = useState(false);
  const fields = status.kind === 'error' ? status.fields : {};

  const change = (key: number, patch: Partial<Row>) => {
    setRows(list => list.map(item => (item.key === key ? { ...item, ...patch } : item)));
    setDirty(true);
  };

  function fillWeekly() {
    // Hanya mengganti isian di layar; baru tersimpan setelah "Simpan target".
    setRows(weeklyTargets(period).map(row));
    setDirty(true);
    setStatus({ kind: 'idle' });
  }

  function addRow() {
    const last = rows[rows.length - 1];
    const startsOn = last ? fromDate(toDate(last.endsOn) + DAY_MS) : period.startsOn;
    const endsOn = fromDate(Math.min(toDate(startsOn) + 6 * DAY_MS, toDate(period.endsOn)));
    setRows(list => [...list, row({ label: `Pekan ${list.length + 1}`, startsOn, endsOn, cumulativeTarget: last?.cumulativeTarget ?? '' })]);
    setDirty(true);
  }

  async function save() {
    setStatus({ kind: 'busy' });
    try {
      const body = rows.map(item => ({ ...item, cumulativeTarget: item.cumulativeTarget.replace(/[.\s]/g, '') }));
      await apiPost(`/api/periods/${encodeURIComponent(period.id)}/targets`, { targets: body });
      setStatus({ kind: 'saved' });
      setDirty(false);
      onSaved();
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error), fields: error instanceof ApiError ? error.fields : {} });
    }
  }

  const last = rows[rows.length - 1];
  const lastTarget = Number(last?.cumulativeTarget.replace(/[.\s]/g, '') ?? 0);
  const field = (index: number, name: string) => fields[`targets.${index}.${name}`];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button onClick={fillWeekly}>Isi otomatis per pekan</Button>
        <Button tone="ghost" onClick={addRow}>
          Tambah baris
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">
          Belum ada target mingguan, jadi grafik capaian per pekan di dashboard kosong. Pakai &ldquo;Isi otomatis per pekan&rdquo; lalu sesuaikan angkanya.
        </p>
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                <th className="px-1 py-2">Label</th>
                <th className="px-1 py-2">Mulai</th>
                <th className="px-1 py-2">Selesai</th>
                <th className="px-1 py-2">Target kumulatif (Rp)</th>
                <th className="px-1 py-2">
                  <span className="sr-only">Aksi</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item, index) => (
                <tr key={item.key} className="align-top">
                  {(['label', 'startsOn', 'endsOn', 'cumulativeTarget'] as const).map(name => {
                    const error = field(index, name);
                    const labels = { label: 'Label', startsOn: 'Mulai', endsOn: 'Selesai', cumulativeTarget: 'Target kumulatif' };
                    return (
                      <td key={name} className="px-1 py-1.5">
                        <input
                          aria-label={`${labels[name]} baris ${index + 1}`}
                          type={name === 'startsOn' || name === 'endsOn' ? 'date' : 'text'}
                          inputMode={name === 'cumulativeTarget' ? 'numeric' : undefined}
                          min={name === 'startsOn' || name === 'endsOn' ? period.startsOn : undefined}
                          max={name === 'startsOn' || name === 'endsOn' ? period.endsOn : undefined}
                          maxLength={name === 'label' ? 40 : undefined}
                          value={item[name]}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `target-${item.key}-${name}-error` : undefined}
                          onChange={event => change(item.key, { [name]: event.target.value })}
                          className={cx(CELL_INPUT, error ? 'border-red-600' : 'border-slate-300')}
                        />
                        {error && (
                          <p id={`target-${item.key}-${name}-error`} className="mt-1 text-xs font-medium text-red-700">
                            {error}
                          </p>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-1 py-1.5">
                    <Button
                      tone="ghost"
                      onClick={() => {
                        setRows(list => list.filter(other => other.key !== item.key));
                        setDirty(true);
                      }}
                    >
                      Hapus<span className="sr-only"> baris {index + 1}</span>
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {last && Number.isFinite(lastTarget) && lastTarget !== period.targetAmount && (
        <p className="text-sm text-amber-900">
          <span aria-hidden>! </span>Target kumulatif baris terakhir ({formatRupiah(lastTarget)}) belum sama dengan target periode (
          {formatRupiah(period.targetAmount)}).
        </p>
      )}

      <div aria-live="polite">
        {status.kind === 'error' && (
          <Alert tone="error" title="Target belum tersimpan">
            {status.message}
          </Alert>
        )}
        {status.kind === 'saved' && !dirty && (
          <p className="text-sm font-medium text-emerald-800">
            <span aria-hidden>✓ </span>Target mingguan tersimpan.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button tone="primary" busy={status.kind === 'busy'} busyLabel="Menyimpan…" onClick={save}>
          Simpan target
        </Button>
        {dirty && <span className="text-sm text-slate-600">Ada perubahan yang belum disimpan.</span>}
      </div>
    </div>
  );
}

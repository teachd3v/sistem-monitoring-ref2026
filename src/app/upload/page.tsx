'use client';

import Link from 'next/link';
import { useId, useRef, useState } from 'react';
import type { ImportResult } from '@/server/services/statement-import';
import { NoAccess } from '@/components/AppShell';
import { Alert, Button, EmptyState, PageHeader, Section, SelectField, Spinner, cx } from '@/components/ui';
import { ApiError, apiPost, errorMessage } from '@/lib/api';
import { formatDateTime, formatNumber, formatRupiah } from '@/lib/format';
import { useSession } from '@/lib/session';
import { readStatementFile, REQUIRED_COLUMNS, type StatementRow } from '@/lib/statement-table';

type DateOrder = 'dmy' | 'mdy';

type Step =
  | { kind: 'idle' }
  | { kind: 'reading' }
  | { kind: 'fileError'; message: string }
  | { kind: 'checking' }
  | { kind: 'needsDateOrder'; message: string }
  | { kind: 'checked'; result: ImportResult }
  | { kind: 'saving'; result: ImportResult }
  | { kind: 'saved'; result: ImportResult }
  | { kind: 'requestError'; message: string; result?: ImportResult };

const MAX_FILE_BYTES = 5 * 1024 * 1024;

const RULE_LABELS: Record<ImportResult['rows'][number]['tag']['rule'], string> = {
  kode_unik: 'kode unik nominal',
  organ: 'organ pengunggah',
  subuh: 'jam subuh',
  jumat: 'hari Jumat',
  zakat: 'kata "zakat"',
  default: 'bawaan',
  tidak_ada: 'tidak ada yang cocok',
};

const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
const TD = 'px-3 py-2 align-top text-sm text-slate-800';

function FtGenerator() {
  const [value, setValue] = useState('');
  const [copied, setCopied] = useState(false);
  function generate() {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let result = '';
    while (result.length < 9) {
      const [byte] = crypto.getRandomValues(new Uint8Array(1));
      if (byte < 252) result += alphabet[byte % 36];
    }
    setValue(result);
    setCopied(false);
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button onClick={generate}>Buat FT Number</Button>
      {value && (
        <>
          <output className="rounded-md bg-slate-100 px-3 py-1.5 font-mono text-sm" aria-label="FT Number baru">
            {value}
          </output>
          <Button
            tone="ghost"
            onClick={async () => {
              await navigator.clipboard.writeText(value);
              setCopied(true);
            }}
          >
            {copied ? 'Tersalin ✓' : 'Salin'}
          </Button>
        </>
      )}
    </div>
  );
}

export default function UploadPage() {
  const { reference, user, can } = useSession();
  const fixedOrgan = user.organId && user.role !== 'admin' ? user.organId : null;
  const [organId, setOrganId] = useState(fixedOrgan ?? '');
  const [file, setFile] = useState<{ name: string; rows: StatementRow[] } | null>(null);
  const [dateOrder, setDateOrder] = useState<DateOrder | null>(null);
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const inputRef = useRef<HTMLInputElement>(null);
  const fileHintId = useId();

  if (!can('transactions:import')) return <NoAccess>Upload rekening koran hanya untuk admin dan tim keuangan.</NoAccess>;

  async function send(rows: StatementRow[], fileName: string, order: DateOrder | null, dryRun: boolean): Promise<void> {
    const previous = step.kind === 'checked' ? step.result : null;
    setStep(dryRun ? { kind: 'checking' } : { kind: 'saving', result: previous! });
    try {
      const result = await apiPost<ImportResult>('/api/transactions/import', { sourceOrganId: organId, fileName, rows, dateOrder: order, dryRun });
      setStep(dryRun ? { kind: 'checked', result } : { kind: 'saved', result });
    } catch (error) {
      if (error instanceof ApiError && error.status === 422 && error.body) {
        return setStep({ kind: 'checked', result: error.body as ImportResult });
      }
      if (error instanceof ApiError && error.fields.dateOrder && !order) {
        return setStep({ kind: 'needsDateOrder', message: error.message });
      }
      setStep({ kind: 'requestError', message: errorMessage(error), result: previous ?? undefined });
    }
  }

  async function onFile(selected: File | undefined) {
    setFile(null);
    setDateOrder(null);
    if (!selected) return setStep({ kind: 'idle' });
    if (!/\.(csv|xlsx)$/i.test(selected.name)) return setStep({ kind: 'fileError', message: 'Format file harus .csv atau .xlsx. File .xls lama perlu disimpan ulang sebagai .xlsx dulu.' });
    if (selected.size > MAX_FILE_BYTES) return setStep({ kind: 'fileError', message: 'File lebih dari 5 MB. Pecah menjadi beberapa file.' });

    setStep({ kind: 'reading' });
    try {
      const table = await readStatementFile(selected);
      if (table.missing.length > 0) {
        return setStep({
          kind: 'fileError',
          message: `Kolom ${table.missing.join(', ')} tidak ditemukan. Kolom yang ada: ${table.headers.join(', ') || '(kosong)'}. Pakai template di atas.`,
        });
      }
      if (table.rows.length === 0) return setStep({ kind: 'fileError', message: 'File tidak berisi baris mutasi.' });
      setFile({ name: selected.name, rows: table.rows });
      await send(table.rows, selected.name, null, true);
    } catch {
      setStep({ kind: 'fileError', message: 'File tidak bisa dibaca. Pastikan file tidak rusak dan tidak dikunci kata sandi.' });
    }
  }

  function reset() {
    setFile(null);
    setDateOrder(null);
    setStep({ kind: 'idle' });
    if (inputRef.current) inputRef.current.value = '';
  }

  const result = step.kind === 'checked' || step.kind === 'saving' || step.kind === 'saved' ? step.result : step.kind === 'requestError' ? step.result : undefined;
  const busy = step.kind === 'reading' || step.kind === 'checking' || step.kind === 'saving';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Upload rekening koran"
        description={`Mutasi masuk dicatat sebagai transaksi ${reference.period.name} berstatus menunggu, lalu diperiksa validator.`}
      />

      <Section title="Cara menyiapkan file">
        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
          <li>
            Unduh{' '}
            <a href="/template_csv_rekening_koran_BSI.xlsx" download className="font-semibold text-emerald-800 underline">
              template rekening koran (Excel)
            </a>
            . Kolom wajib: {REQUIRED_COLUMNS.map(column => <code key={column} className="mx-0.5 rounded bg-slate-100 px-1">{column}</code>)}.
          </li>
          <li>
            Tulis nama donatur di akhir kolom Description setelah tanda strip, misalnya <code className="rounded bg-slate-100 px-1">Transfer zakat - Budi Santoso</code>.
          </li>
          <li>Tanggal boleh 20/02/2026 atau 2/20/2026, tapi satu file harus memakai satu format. Tanggal harus di dalam periode kampanye.</li>
          <li>FT Number boleh kosong untuk setoran tunai; sistem membuatkannya. Mutasi yang FT Number-nya sudah tercatat dilewati.</li>
        </ol>
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer font-semibold text-slate-800">Butuh FT Number untuk dicatat manual?</summary>
          <div className="mt-3">
            <FtGenerator />
          </div>
        </details>
      </Section>

      <Section title="Pilih file">
        <div className="grid gap-4 sm:grid-cols-2">
          {fixedOrgan ? (
            <div className="text-sm">
              <p className="font-medium text-slate-800">Organ pengunggah</p>
              <p className="mt-1.5 rounded-lg bg-slate-100 px-3 py-2">{reference.organs.find(organ => organ.id === fixedOrgan)?.name}</p>
            </div>
          ) : (
            <SelectField
              label="Organ pengunggah"
              required
              value={organId}
              placeholder="Pilih organ pemilik rekening"
              hint="Dipakai untuk menebak campaign: mutasi organ diarahkan ke campaign organ tersebut."
              options={reference.organs.map(organ => ({ value: organ.id, label: organ.name }))}
              onChange={event => {
                setOrganId(event.target.value);
                reset();
              }}
            />
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="statement-file" className="text-sm font-medium text-slate-800">
              File rekening koran<span className="text-red-700"> *</span>
            </label>
            <input
              ref={inputRef}
              id="statement-file"
              type="file"
              accept=".csv,.xlsx"
              disabled={!organId || busy}
              aria-describedby={fileHintId}
              onChange={event => onFile(event.target.files?.[0])}
              className="min-h-11 rounded-lg border border-slate-300 bg-white text-sm file:mr-3 file:min-h-11 file:border-0 file:bg-slate-100 file:px-4 file:py-2 file:font-semibold disabled:cursor-not-allowed disabled:opacity-60"
            />
            <p id={fileHintId} className="text-xs text-slate-600">
              {organId ? 'CSV atau Excel (.xlsx), maksimal 5 MB dan 1.000 baris.' : 'Pilih organ pengunggah dulu.'}
            </p>
          </div>
        </div>
      </Section>

      <div aria-live="polite" className="space-y-4">
        {(step.kind === 'reading' || step.kind === 'checking') && (
          <p className="flex items-center gap-2 text-sm text-slate-700">
            <Spinner /> {step.kind === 'reading' ? 'Membaca file…' : 'Memeriksa isi file…'}
          </p>
        )}
        {step.kind === 'fileError' && (
          <Alert tone="error" title="File belum bisa dipakai">
            {step.message}
          </Alert>
        )}
        {step.kind === 'requestError' && (
          <Alert tone="error" title={result ? 'Transaksi belum tercatat' : 'File belum bisa diperiksa'}>
            {step.message}
          </Alert>
        )}
      </div>

      {step.kind === 'needsDateOrder' && file && (
        <Section title="Format tanggal di file ini">
          <p className="mb-3 text-sm text-slate-700">{step.message}</p>
          <p className="mb-3 text-sm text-slate-700">
            Contoh dari file: <code className="rounded bg-slate-100 px-1">{file.rows[0]?.date}</code>
          </p>
          <fieldset className="space-y-2">
            <legend className="sr-only">Format tanggal</legend>
            {(['dmy', 'mdy'] as const).map(order => (
              <label key={order} className="flex items-center gap-2 text-sm">
                <input type="radio" name="dateOrder" value={order} checked={dateOrder === order} onChange={() => setDateOrder(order)} className="accent-emerald-700" />
                {order === 'dmy' ? 'Hari/bulan/tahun (03/02/2026 = 3 Februari)' : 'Bulan/hari/tahun (03/02/2026 = 2 Maret)'}
              </label>
            ))}
          </fieldset>
          <Button tone="primary" className="mt-4" disabled={!dateOrder} onClick={() => send(file.rows, file.name, dateOrder, true)}>
            Periksa ulang file
          </Button>
        </Section>
      )}

      {result && file && (
        <ResultView
          result={result}
          saved={step.kind === 'saved'}
          saving={step.kind === 'saving'}
          onSave={() => send(file.rows, file.name, result.dateOrder, false)}
          onReset={reset}
        />
      )}
    </div>
  );
}

function ResultView({ result, saved, saving, onSave, onReset }: { result: ImportResult; saved: boolean; saving: boolean; onSave: () => void; onReset: () => void }) {
  const { summary } = result;
  const total = result.rows.reduce((sum, row) => sum + row.amount, 0);
  const invalid = result.status === 'invalid';
  const [showAll, setShowAll] = useState(false);
  const rows = showAll ? result.rows : result.rows.slice(0, 50);

  return (
    <Section
      title={saved ? 'Hasil upload' : 'Pratinjau'}
      actions={
        <Button tone="ghost" onClick={onReset}>
          Unggah file lain
        </Button>
      }
    >
      <div className="space-y-4">
        {invalid && (
          <Alert tone="error" title={`${formatNumber(summary.errors.length)} baris perlu dibetulkan`}>
            Tidak ada yang dicatat. Betulkan baris berikut di file, lalu unggah ulang.
            <ul className="mt-2 max-h-60 list-disc space-y-0.5 overflow-y-auto pl-5">
              {summary.errors.map(error => (
                <li key={`${error.line}-${error.message}`}>
                  Baris {error.line}
                  {error.ftNumber ? ` (${error.ftNumber})` : ''}: {error.message}
                </li>
              ))}
            </ul>
          </Alert>
        )}
        {saved && (
          <Alert tone="success" title={`${formatNumber(summary.inserted)} transaksi tercatat`}>
            Transaksi menunggu diperiksa validator.{' '}
            <Link href="/validasi" className="font-semibold underline">
              Buka daftar transaksi
            </Link>
          </Alert>
        )}

        <dl className="grid gap-3 sm:grid-cols-4">
          {[
            ['Baris di file', summary.totalRows],
            [saved ? 'Tercatat' : 'Siap dicatat', saved ? summary.inserted : summary.readyRows],
            ['Sudah tercatat sebelumnya', summary.dbDuplicates.length],
            ['Dobel di file', summary.inFileDuplicates.length],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg bg-slate-50 p-3">
              <dt className="text-xs text-slate-600">{label}</dt>
              <dd className="text-xl font-bold tabular">{formatNumber(value as number)}</dd>
            </div>
          ))}
        </dl>

        {summary.dbDuplicates.length + summary.inFileDuplicates.length > 0 && (
          <details className="text-sm text-slate-700">
            <summary className="cursor-pointer font-medium">Lihat baris yang dilewati</summary>
            <ul className="mt-2 list-disc pl-5">
              {summary.dbDuplicates.map(item => (
                <li key={`db-${item.line}`}>
                  Baris {item.line}: {item.ftNumber} sudah tercatat
                </li>
              ))}
              {summary.inFileDuplicates.map(item => (
                <li key={`file-${item.line}`}>
                  Baris {item.line}: {item.ftNumber} muncul lebih dari sekali di file
                </li>
              ))}
            </ul>
          </details>
        )}

        {result.rows.length === 0 && !invalid && <EmptyState title="Tidak ada mutasi baru">Semua FT Number di file ini sudah tercatat.</EmptyState>}

        {result.rows.length > 0 && !invalid && (
          <>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[820px] divide-y divide-slate-200">
                <thead className="bg-slate-50">
                  <tr>
                    <th className={TH}>Baris</th>
                    <th className={TH}>Tanggal</th>
                    <th className={TH}>Donatur · keterangan</th>
                    <th className={`${TH} text-right`}>Nominal</th>
                    <th className={TH}>Tebakan campaign</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map(row => (
                    <tr key={row.line}>
                      <td className={`${TD} tabular text-slate-500`}>{row.line}</td>
                      <td className={`${TD} whitespace-nowrap`}>{formatDateTime(row.transactedAt)}</td>
                      <td className={TD}>
                        <p className="font-medium">{row.donorName || <span className="text-slate-500">Hamba Allah</span>}</p>
                        <p className="text-slate-600">{row.description}</p>
                        <p className="font-mono text-xs text-slate-500">
                          {row.ftGenerated ? (saved ? `${row.ftNumber} (dibuat otomatis)` : 'FT dibuat otomatis') : row.ftNumber}
                        </p>
                      </td>
                      <td className={`${TD} whitespace-nowrap text-right font-semibold tabular`}>{formatRupiah(row.amount)}</td>
                      <td className={TD}>
                        <p className={cx(!row.tag.campaignName && 'text-amber-800')}>{row.tag.campaignName ?? 'Belum ada, ditentukan validator'}</p>
                        <p className="text-xs text-slate-500">dari {RULE_LABELS[row.tag.rule]}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.rows.length > 50 && (
              <Button tone="ghost" onClick={() => setShowAll(value => !value)} aria-expanded={showAll}>
                {showAll ? 'Tampilkan 50 baris pertama' : `Tampilkan semua ${formatNumber(result.rows.length)} baris`}
              </Button>
            )}
            {!saved && (
              <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-700">
                  Total <strong className="tabular">{formatRupiah(total)}</strong> dari {formatNumber(result.rows.length)} mutasi baru.
                  {summary.autoGenerated.length > 0 && ` ${formatNumber(summary.autoGenerated.length)} FT Number dibuat otomatis.`}
                </p>
                <Button tone="primary" busy={saving} busyLabel="Mencatat…" onClick={onSave}>
                  Catat {formatNumber(result.rows.length)} transaksi
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </Section>
  );
}

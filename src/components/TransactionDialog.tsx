'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { TransactionItem } from '@/server/repositories/transactions';
import { ApiError, apiPost, errorMessage } from '@/lib/api';
import { CATEGORY_LABELS, DONOR_TYPE_LABELS, METHOD_LABELS, formatDateTime, formatRupiah } from '@/lib/format';
import { useSession } from '@/lib/session';
import { Alert, Button, Dialog, SelectField, StatusBadge, TextAreaField, TextField } from './ui';

export type TransactionMode = 'validate' | 'edit' | 'review' | 'reject' | 'reopen';

const TITLES: Record<TransactionMode, string> = {
  validate: 'Periksa transaksi',
  edit: 'Edit data mutasi',
  review: 'Tandai perlu dicek',
  reject: 'Tolak transaksi',
  reopen: 'Buka ulang transaksi',
};

type Submit = { status: 'idle' } | { status: 'busy' } | { status: 'error'; message: string; fields: Record<string, string>; conflict: boolean };

function Summary({ transaction }: { transaction: TransactionItem }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-lg bg-slate-50 p-3 text-sm">
      <dt className="text-slate-500">Nominal</dt>
      <dd className="font-semibold tabular">{formatRupiah(transaction.amount)}</dd>
      <dt className="text-slate-500">Tanggal</dt>
      <dd>{formatDateTime(transaction.transactedAt)}</dd>
      <dt className="text-slate-500">Donatur</dt>
      <dd>{transaction.donorName || <span className="text-slate-500">Tanpa nama (Hamba Allah)</span>}</dd>
      <dt className="text-slate-500">Keterangan</dt>
      <dd className="break-words">{transaction.description || '—'}</dd>
      <dt className="text-slate-500">FT Number</dt>
      <dd className="font-mono text-xs leading-5">{transaction.ftNumber}</dd>
      <dt className="text-slate-500">Organ sumber</dt>
      <dd>{transaction.sourceOrgan.name}</dd>
      <dt className="text-slate-500">Status</dt>
      <dd>
        <StatusBadge status={transaction.status} />
      </dd>
      {transaction.reviewNote && (
        <>
          <dt className="text-slate-500">Catatan</dt>
          <dd className="break-words">{transaction.reviewNote}</dd>
        </>
      )}
    </dl>
  );
}

function RadioGroup<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  error,
}: {
  legend: string;
  name: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
  error?: string;
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-800">
        {legend}
        <span className="text-red-700"> *</span>
      </legend>
      <div className="mt-1.5 flex flex-wrap gap-2">
        {(Object.keys(options) as T[]).map(option => (
          <label
            key={option}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm has-[:checked]:border-emerald-700 has-[:checked]:bg-emerald-50 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-emerald-700"
          >
            <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} className="accent-emerald-700" />
            {options[option]}
          </label>
        ))}
      </div>
      {error && <p className="mt-1 text-sm font-medium text-red-700">{error}</p>}
    </fieldset>
  );
}

/** datetime-local butuh 'YYYY-MM-DDTHH:MM:SS'. */
const toInputDateTime = (value: string) => value.replace(' ', 'T').slice(0, 19);

export function TransactionDialog({
  transaction,
  initialMode,
  onClose,
  onDone,
}: {
  transaction: TransactionItem;
  initialMode: TransactionMode;
  onClose: () => void;
  /** Dipanggil setelah aksi berhasil, dengan pesan untuk ditampilkan di halaman. */
  onDone: (message: string) => void;
}) {
  const { reference, can, user } = useSession();
  const [mode, setMode] = useState<TransactionMode>(initialMode);
  const [submit, setSubmit] = useState<Submit>({ status: 'idle' });

  const campaignOf = (id: string) => reference.campaigns.find(campaign => campaign.id === id);
  const initialCampaign = transaction.campaign ? campaignOf(transaction.campaign.id) : undefined;
  const [validateForm, setValidateForm] = useState({
    campaignId: initialCampaign?.id ?? '',
    programOrganId: transaction.programOrgan?.id ?? initialCampaign?.organId ?? '',
    donationTypeCode: transaction.donationTypeCode ?? initialCampaign?.defaultDonationType ?? '',
    donorType: (transaction.donorType ?? 'individu') as keyof typeof DONOR_TYPE_LABELS,
    category: (transaction.category ?? 'uang') as keyof typeof CATEGORY_LABELS,
    method: (transaction.method ?? 'transfer') as keyof typeof METHOD_LABELS,
  });
  const [editForm, setEditForm] = useState({
    transactedAt: toInputDateTime(transaction.transactedAt),
    donorName: transaction.donorName,
    description: transaction.description,
    amount: String(transaction.amount),
  });
  const [note, setNote] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  // Setelah gagal, fokus pindah ke isian pertama yang salah, atau ke pesan error.
  useEffect(() => {
    if (submit.status !== 'error') return;
    const form = formRef.current;
    const target = form?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? form?.querySelector<HTMLElement>('[role="alert"]');
    target?.focus();
  }, [submit]);

  const fields = submit.status === 'error' ? submit.fields : {};
  const busy = submit.status === 'busy';
  const switchMode = (next: TransactionMode) => {
    setMode(next);
    setSubmit({ status: 'idle' });
    setNote('');
  };

  async function send(action: string, body: Record<string, unknown>, success: string) {
    setSubmit({ status: 'busy' });
    try {
      await apiPost(`/api/transactions/${encodeURIComponent(transaction.id)}/${action}`, { ...body, updatedAt: transaction.updatedAt });
      onDone(success);
    } catch (error) {
      setSubmit({
        status: 'error',
        message: errorMessage(error),
        fields: error instanceof ApiError ? error.fields : {},
        conflict: error instanceof ApiError && error.status === 409,
      });
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const label = transaction.donorName || transaction.ftNumber;
    if (mode === 'validate') return send('validate', validateForm, `Transaksi ${label} tervalidasi.`);
    if (mode === 'edit') {
      const amount = Number(editForm.amount.replace(/\D/g, ''));
      return send('edit', { ...editForm, amount: editForm.amount.trim() === '' ? null : amount }, `Data transaksi ${label} disimpan.`);
    }
    if (mode === 'review') return send('review', { note }, `Transaksi ${label} ditandai perlu dicek.`);
    if (mode === 'reject') return send('reject', { reason: note }, `Transaksi ${label} ditolak.`);
    return send('reopen', { reason: note }, `Transaksi ${label} dikembalikan ke status menunggu.`);
  }

  const editable = transaction.status === 'pending' || transaction.status === 'review';
  const submitLabels: Record<TransactionMode, [string, string]> = {
    validate: ['Validasi transaksi', 'Memvalidasi…'],
    edit: ['Simpan perubahan', 'Menyimpan…'],
    review: ['Tandai perlu dicek', 'Menyimpan…'],
    reject: ['Tolak transaksi', 'Menolak…'],
    reopen: [transaction.status === 'rejected' ? 'Batalkan penolakan' : 'Buka ulang transaksi', 'Menyimpan…'],
  };

  return (
    <Dialog open title={TITLES[mode]} onClose={onClose} size="lg">
      <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-5">
        <Summary transaction={transaction} />

        {submit.status === 'error' && (
          <Alert
            tone="error"
            title={submit.conflict ? 'Transaksi ini baru saja diubah orang lain' : 'Belum tersimpan'}
            action={
              submit.conflict && (
                <Button onClick={() => onDone('')} className="self-start">
                  Muat ulang daftar
                </Button>
              )
            }
          >
            {submit.message}
          </Alert>
        )}

        {mode === 'validate' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <SelectField
                label="Campaign"
                required
                value={validateForm.campaignId}
                error={fields.campaignId}
                placeholder="Pilih campaign"
                hint={transaction.uniqueCode ? `Kode unik nominal: ${transaction.uniqueCode}` : 'Tebakan awal diisi otomatis dari kode unik, organ, dan waktu transfer.'}
                options={reference.campaigns.map(campaign => ({ value: campaign.id, label: campaign.uniqueCode ? `${campaign.name} (kode ${campaign.uniqueCode})` : campaign.name }))}
                onChange={event => {
                  const campaign = campaignOf(event.target.value);
                  setValidateForm(form => ({
                    ...form,
                    campaignId: event.target.value,
                    programOrganId: campaign?.organId ?? form.programOrganId,
                    donationTypeCode: campaign?.defaultDonationType ?? form.donationTypeCode,
                  }));
                }}
              />
            </div>
            <SelectField
              label="Organ program"
              required
              value={validateForm.programOrganId}
              error={fields.programOrganId}
              hint="Mengikuti campaign. Ubah kalau dana dipakai organ lain."
              options={reference.organs.map(organ => ({ value: organ.id, label: organ.name }))}
              onChange={event => setValidateForm(form => ({ ...form, programOrganId: event.target.value }))}
            />
            <SelectField
              label="Jenis donasi"
              required
              value={validateForm.donationTypeCode}
              error={fields.donationTypeCode}
              options={reference.donationTypes.map(type => ({ value: type.code, label: type.label }))}
              onChange={event => setValidateForm(form => ({ ...form, donationTypeCode: event.target.value }))}
            />
            <RadioGroup legend="Tipe donatur" name="donorType" value={validateForm.donorType} options={DONOR_TYPE_LABELS} error={fields.donorType} onChange={donorType => setValidateForm(form => ({ ...form, donorType }))} />
            <RadioGroup legend="Kategori" name="category" value={validateForm.category} options={CATEGORY_LABELS} error={fields.category} onChange={category => setValidateForm(form => ({ ...form, category }))} />
            <RadioGroup legend="Metode" name="method" value={validateForm.method} options={METHOD_LABELS} error={fields.method} onChange={method => setValidateForm(form => ({ ...form, method }))} />
          </div>
        )}

        {mode === 'edit' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Alert tone="info">Pakai ini hanya untuk membetulkan salah ketik di rekening koran. Setiap perubahan tercatat di riwayat.</Alert>
            <TextField
              label="Tanggal dan jam"
              required
              type="datetime-local"
              step={1}
              value={editForm.transactedAt}
              error={fields.transactedAt}
              onChange={event => setEditForm(form => ({ ...form, transactedAt: event.target.value }))}
            />
            <TextField
              label="Nominal (Rp)"
              required
              inputMode="numeric"
              value={editForm.amount}
              error={fields.amount}
              hint="Angka saja, tanpa titik."
              onChange={event => setEditForm(form => ({ ...form, amount: event.target.value }))}
            />
            <TextField
              label="Nama donatur"
              value={editForm.donorName}
              maxLength={200}
              error={fields.donorName}
              hint="Kosongkan untuk Hamba Allah."
              onChange={event => setEditForm(form => ({ ...form, donorName: event.target.value }))}
            />
            <TextField
              label="Keterangan"
              value={editForm.description}
              maxLength={500}
              error={fields.description}
              onChange={event => setEditForm(form => ({ ...form, description: event.target.value }))}
            />
          </div>
        )}

        {mode === 'review' && (
          <TextAreaField
            label="Apa yang perlu dicek?"
            required
            value={note}
            maxLength={500}
            error={fields.note}
            hint="Contoh: nominal tidak cocok dengan bukti transfer. Catatan ini terlihat oleh validator lain."
            onChange={event => setNote(event.target.value)}
          />
        )}

        {mode === 'reject' && (
          <>
            <Alert tone="warning" title="Transaksi ditolak tidak dihitung di dashboard">
              Tolak hanya untuk mutasi yang bukan donasi, misalnya transfer antar rekening. Penolakan bisa dibatalkan oleh validator.
            </Alert>
            <TextAreaField label="Alasan" value={note} maxLength={500} error={fields.reason} onChange={event => setNote(event.target.value)} />
          </>
        )}

        {mode === 'reopen' && (
          <>
            <Alert tone="warning" title={transaction.status === 'validated' ? 'Angka dashboard akan berkurang' : 'Transaksi kembali ke daftar menunggu'}>
              {transaction.status === 'validated'
                ? 'Transaksi kembali ke status menunggu dan tidak dihitung sampai divalidasi lagi.'
                : 'Transaksi bisa diperiksa dan divalidasi lagi.'}
            </Alert>
            <TextAreaField
              label="Alasan"
              required={transaction.status === 'validated'}
              value={note}
              maxLength={500}
              error={fields.reason}
              onChange={event => setNote(event.target.value)}
            />
          </>
        )}

        <div className="sticky -bottom-4 -mx-5 -mb-4 flex flex-col-reverse gap-3 border-t border-slate-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-2">
            {mode === 'validate' && editable && (
              <>
                {can('transactions:edit') && (
                  <Button tone="ghost" onClick={() => switchMode('edit')}>
                    Edit data mutasi
                  </Button>
                )}
                {transaction.status === 'pending' && (
                  <Button tone="ghost" onClick={() => switchMode('review')}>
                    Tandai perlu dicek
                  </Button>
                )}
                <Button tone="dangerGhost" onClick={() => switchMode('reject')}>
                  Tolak
                </Button>
              </>
            )}
            {mode !== 'validate' && initialMode === 'validate' && (
              <Button tone="ghost" onClick={() => switchMode('validate')}>
                ← Kembali
              </Button>
            )}
          </div>
          <div className="flex gap-2 sm:justify-end">
            <Button onClick={onClose}>Batal</Button>
            {!(mode === 'reopen' && transaction.status === 'validated' && user.role !== 'admin') && (
              <Button type="submit" tone={mode === 'reject' ? 'danger' : 'primary'} busy={busy} busyLabel={submitLabels[mode][1]}>
                {submitLabels[mode][0]}
              </Button>
            )}
          </div>
        </div>
      </form>
    </Dialog>
  );
}

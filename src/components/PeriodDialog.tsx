'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { BrandingKind, Period } from '@/server/repositories/periods';
import { ApiError, apiPost, apiPostForm, errorMessage } from '@/lib/api';
import { refreshBranding } from '@/lib/branding';
import { Alert, Button, Dialog, TextField } from './ui';

type Submit = { status: 'idle' } | { status: 'busy' } | { status: 'error'; message: string; fields: Record<string, string> };

interface Form {
  code: string;
  name: string;
  startsOn: string;
  endsOn: string;
  targetAmount: string;
}

const CODE_PATTERN = /^[A-Za-z0-9]{3,20}$/;

/** Cek di browser supaya kesalahan umum langsung terlihat; server tetap memeriksa ulang. */
function checkForm(form: Form, isNew: boolean): Record<string, string> {
  const errors: Record<string, string> = {};
  if (isNew && !form.code.trim()) errors.code = 'Wajib diisi.';
  else if (isNew && !CODE_PATTERN.test(form.code.trim())) errors.code = 'Pakai 3–20 huruf atau angka tanpa spasi, mis. REF2027.';
  if (!form.name.trim()) errors.name = 'Wajib diisi.';
  if (!form.startsOn) errors.startsOn = 'Wajib diisi.';
  if (!form.endsOn) errors.endsOn = 'Wajib diisi.';
  else if (form.startsOn && form.endsOn < form.startsOn) errors.endsOn = 'Harus sama atau setelah tanggal mulai.';
  if (!form.targetAmount.trim()) errors.targetAmount = 'Wajib diisi.';
  else if (!/^\d+$/.test(form.targetAmount.replace(/[.\s]/g, ''))) errors.targetAmount = 'Isi angka rupiah bulat, tanpa koma.';
  return errors;
}

export function PeriodDialog({
  period,
  onClose,
  onSaved,
}: {
  /** null untuk menambah periode baru. */
  period: Period | null;
  onClose: () => void;
  /** Dipanggil setelah periode atau gambarnya tersimpan. `close` true kalau dialog boleh ditutup. */
  onSaved: (period: Period, message: string, close: boolean) => void;
}) {
  const [form, setForm] = useState<Form>({
    code: period?.code ?? '',
    name: period?.name ?? '',
    startsOn: period?.startsOn ?? '',
    endsOn: period?.endsOn ?? '',
    targetAmount: period ? String(period.targetAmount) : '',
  });
  const [submit, setSubmit] = useState<Submit>({ status: 'idle' });
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (submit.status !== 'error') return;
    const target =
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? formRef.current?.querySelector<HTMLElement>('[role="alert"]');
    target?.focus();
  }, [submit]);

  const fields = submit.status === 'error' ? submit.fields : {};
  const update = (patch: Partial<Form>) => setForm(value => ({ ...value, ...patch }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const invalid = checkForm(form, !period);
    if (Object.keys(invalid).length > 0) {
      setSubmit({ status: 'error', message: 'Periksa lagi isian yang ditandai.', fields: invalid });
      return;
    }
    const body = { name: form.name, startsOn: form.startsOn, endsOn: form.endsOn, targetAmount: form.targetAmount.replace(/[.\s]/g, '') };
    setSubmit({ status: 'busy' });
    try {
      if (period) {
        const result = await apiPost<{ period: Period }>(`/api/periods/${encodeURIComponent(period.id)}`, body);
        if (result.period.isActive) void refreshBranding();
        onSaved(result.period, `Perubahan untuk ${result.period.name} tersimpan.`, true);
      } else {
        const result = await apiPost<{ period: Period }>('/api/periods', { ...body, code: form.code });
        onSaved(result.period, `${result.period.name} sudah ditambahkan. Upload logo dan favicon-nya di bagian bawah.`, false);
      }
    } catch (error) {
      setSubmit({ status: 'error', message: errorMessage(error), fields: error instanceof ApiError ? error.fields : {} });
    }
  }

  return (
    <Dialog
      open
      title={period ? `Ubah ${period.name}` : 'Tambah periode'}
      description={period ? undefined : 'Periode baru belum aktif. Setelah disimpan, kamu bisa langsung upload logo dan favicon-nya.'}
      onClose={onClose}
    >
      <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-5">
        {submit.status === 'error' && (
          <Alert tone="error" title="Belum tersimpan">
            <p tabIndex={-1} role="alert">
              {submit.message}
            </p>
          </Alert>
        )}

        {period ? (
          <p className="text-sm text-slate-600">
            Kode periode: <span className="font-mono font-semibold text-slate-900">{period.code}</span>
          </p>
        ) : (
          <TextField
            label="Kode periode"
            name="code"
            required
            maxLength={20}
            autoCapitalize="characters"
            spellCheck={false}
            value={form.code}
            hint="Tidak bisa diubah setelah disimpan. Contoh: REF2027."
            error={fields.code}
            onChange={event => update({ code: event.target.value.toUpperCase() })}
          />
        )}
        <TextField
          label="Nama periode"
          name="name"
          required
          maxLength={100}
          value={form.name}
          hint="Tampil di judul dashboard dan sebagai teks alternatif logo."
          error={fields.name}
          onChange={event => update({ name: event.target.value })}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Tanggal mulai"
            name="startsOn"
            type="date"
            required
            value={form.startsOn}
            error={fields.startsOn}
            onChange={event => update({ startsOn: event.target.value })}
          />
          <TextField
            label="Tanggal selesai"
            name="endsOn"
            type="date"
            required
            min={form.startsOn || undefined}
            value={form.endsOn}
            error={fields.endsOn}
            onChange={event => update({ endsOn: event.target.value })}
          />
        </div>
        <TextField
          label="Target donasi (Rp)"
          name="targetAmount"
          inputMode="numeric"
          required
          value={form.targetAmount}
          hint="Angka bulat tanpa titik, mis. 1500000000."
          error={fields.targetAmount}
          onChange={event => update({ targetAmount: event.target.value })}
        />

        {period && (
          <section aria-labelledby="branding-heading" className="space-y-4 border-t border-slate-200 pt-4">
            <div>
              <h3 id="branding-heading" className="text-sm font-semibold text-slate-900">
                Logo dan favicon
              </h3>
              <p className="text-sm text-slate-600">
                {period.isActive
                  ? 'Periode ini aktif: logonya tampil di header dan halaman login, favicon-nya di tab browser.'
                  : 'Tampil di dashboard saat periode ini dipilih, dan di seluruh aplikasi setelah periode ini aktif.'}{' '}
                Langsung tersimpan begitu gambar dipilih.
              </p>
            </div>
            <BrandingUpload period={period} kind="logo" onSaved={onSaved} />
            <BrandingUpload period={period} kind="favicon" onSaved={onSaved} />
          </section>
        )}

        <div className="sticky -bottom-4 -mx-5 -mb-4 flex flex-col-reverse gap-3 border-t border-slate-200 bg-white px-5 py-4 sm:flex-row sm:justify-end">
          <Button tone="ghost" onClick={onClose}>
            {period ? 'Tutup' : 'Batal'}
          </Button>
          <Button type="submit" tone="primary" busy={submit.status === 'busy'} busyLabel="Menyimpan…">
            {period ? 'Simpan perubahan' : 'Tambah periode'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

const BRANDING_COPY: Record<BrandingKind, { label: string; hint: string; previewClass: string }> = {
  logo: {
    label: 'Logo',
    hint: 'PNG, JPG, atau WebP, maksimal 2 MB. Latar transparan paling rapi. Otomatis dikecilkan ke tinggi 128 px.',
    previewClass: 'h-16 w-auto max-w-60',
  },
  favicon: {
    label: 'Favicon',
    hint: 'Gambar persegi, PNG/JPG/WebP, minimal 32×32 px. Otomatis dikecilkan ke 64×64 px.',
    previewClass: 'size-12',
  },
};

type UploadState =
  | { status: 'idle' }
  | { status: 'busy'; action: 'upload' | 'remove' }
  | { status: 'confirm' }
  | { status: 'done'; message: string }
  | { status: 'error'; message: string };

function BrandingUpload({ period, kind, onSaved }: { period: Period; kind: BrandingKind; onSaved: (period: Period, message: string, close: boolean) => void }) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<UploadState>({ status: 'idle' });
  const copy = BRANDING_COPY[kind];
  const url = kind === 'logo' ? period.logoUrl : period.faviconUrl;

  async function send(form: FormData, action: 'upload' | 'remove') {
    form.set('kind', kind);
    setState({ status: 'busy', action });
    try {
      const result = await apiPostForm<{ period: Period }>(`/api/periods/${encodeURIComponent(period.id)}/branding`, form);
      if (result.period.isActive) void refreshBranding();
      const message = `${copy.label} ${result.period.name} ${action === 'upload' ? 'sudah diganti' : 'sudah dihapus'}.`;
      setState({ status: 'done', message });
      onSaved(result.period, message, false);
    } catch (error) {
      setState({ status: 'error', message: errorMessage(error) });
    }
  }

  function onPick(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setState({ status: 'error', message: 'Gambar terlalu besar. Maksimal 2 MB.' });
      return;
    }
    const form = new FormData();
    form.set('file', file);
    void send(form, 'upload');
  }

  const busy = state.status === 'busy';
  return (
    <div className="space-y-2">
      <p id={`${id}-label`} className="text-sm font-medium text-slate-900">
        {copy.label}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-h-16 min-w-16 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 p-2">
          {url ? (
            <img src={url} alt={`${copy.label} ${period.name}`} className={`${copy.previewClass} object-contain`} />
          ) : (
            <span className="px-2 text-xs text-slate-600">Belum ada</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            id={`${id}-file`}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-describedby={`${id}-hint`}
            disabled={busy}
            onChange={event => onPick(event.target.files?.[0])}
          />
          <Button
            busy={busy && state.action === 'upload'}
            busyLabel="Mengupload…"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            aria-describedby={`${id}-hint`}
          >
            {url ? `Ganti ${copy.label.toLowerCase()}` : `Upload ${copy.label.toLowerCase()}`}
          </Button>
          {url && (
            <Button tone="ghost" disabled={busy} onClick={() => setState({ status: 'confirm' })}>
              Hapus<span className="sr-only"> {copy.label.toLowerCase()}</span>
            </Button>
          )}
        </div>
      </div>
      <p id={`${id}-hint`} className="text-sm text-slate-600">
        {copy.hint}
      </p>
      <div aria-live="polite">
        {state.status === 'confirm' && (
          <Alert tone="warning" title={`Hapus ${copy.label.toLowerCase()} ${period.name}?`}>
            <p>{kind === 'logo' ? 'Header dan halaman login tampil tanpa logo.' : 'Tab browser kembali memakai favicon bawaan.'}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                tone="primary"
                onClick={() => {
                  const form = new FormData();
                  form.set('remove', '1');
                  void send(form, 'remove');
                }}
              >
                Ya, hapus
              </Button>
              <Button tone="ghost" onClick={() => setState({ status: 'idle' })}>
                Batal
              </Button>
            </div>
          </Alert>
        )}
        {state.status === 'done' && (
          <p className="text-sm font-medium text-emerald-800">
            <span aria-hidden>✓ </span>
            {state.message}
          </p>
        )}
        {state.status === 'error' && (
          <Alert tone="error" title={`${copy.label} belum tersimpan`}>
            {state.message}
          </Alert>
        )}
      </div>
    </div>
  );
}

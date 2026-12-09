'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ManagedCampaign } from '@/server/repositories/period-setup';
import { ApiError, apiPost, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Alert, Button, Dialog, SelectField, TextField } from './ui';

type Submit = { status: 'idle' } | { status: 'busy' } | { status: 'error'; message: string; fields: Record<string, string> };

interface Form {
  name: string;
  organId: string;
  defaultDonationType: string;
  uniqueCode: string;
  isActive: boolean;
}

function checkForm(form: Form): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.name.trim()) errors.name = 'Wajib diisi.';
  if (!form.organId) errors.organId = 'Pilih organ.';
  if (!form.defaultDonationType) errors.defaultDonationType = 'Pilih jenis donasi.';
  if (form.uniqueCode && !/^\d{2}$/.test(form.uniqueCode)) errors.uniqueCode = 'Dua angka, mis. 07. Kosongkan kalau tidak ada.';
  return errors;
}

export function CampaignDialog({
  periodId,
  periodName,
  campaign,
  onClose,
  onSaved,
}: {
  periodId: string;
  periodName: string;
  /** null untuk campaign baru. */
  campaign: ManagedCampaign | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const { reference } = useSession();
  const [form, setForm] = useState<Form>({
    name: campaign?.name ?? '',
    organId: campaign?.organId ?? '',
    defaultDonationType: campaign?.defaultDonationType ?? '',
    uniqueCode: campaign?.uniqueCode ?? '',
    isActive: campaign?.isActive ?? true,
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
    const invalid = checkForm(form);
    if (Object.keys(invalid).length > 0) {
      setSubmit({ status: 'error', message: 'Periksa lagi isian yang ditandai.', fields: invalid });
      return;
    }
    setSubmit({ status: 'busy' });
    try {
      if (campaign) {
        await apiPost(`/api/campaigns/${encodeURIComponent(campaign.id)}`, form);
        onSaved(`Campaign ${form.name.trim()} tersimpan.`);
      } else {
        await apiPost(`/api/periods/${encodeURIComponent(periodId)}/campaigns`, form);
        onSaved(`Campaign ${form.name.trim()} ditambahkan ke ${periodName}.`);
      }
    } catch (error) {
      setSubmit({ status: 'error', message: errorMessage(error), fields: error instanceof ApiError ? error.fields : {} });
    }
  }

  return (
    <Dialog open title={campaign ? `Ubah ${campaign.name}` : 'Tambah campaign'} description={periodName} onClose={onClose}>
      <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-5">
        {submit.status === 'error' && (
          <Alert tone="error" title="Belum tersimpan">
            <p tabIndex={-1} role="alert">
              {submit.message}
            </p>
          </Alert>
        )}
        <TextField
          label="Nama campaign"
          name="name"
          required
          maxLength={100}
          value={form.name}
          hint='Tebakan otomatis saat upload memakai pola nama seperti "Zakat <kode organ>", "Sedekah Ramadan", dan "Sedekah Jumat".'
          error={fields.name}
          onChange={event => update({ name: event.target.value })}
        />
        <SelectField
          label="Organ program"
          name="organId"
          required
          placeholder="Pilih organ"
          value={form.organId}
          options={reference.organs.map(organ => ({ value: organ.id, label: organ.name }))}
          error={fields.organId}
          onChange={event => update({ organId: event.target.value })}
        />
        <SelectField
          label="Jenis donasi bawaan"
          name="defaultDonationType"
          required
          placeholder="Pilih jenis donasi"
          value={form.defaultDonationType}
          options={reference.donationTypes.map(type => ({ value: type.code, label: type.label }))}
          hint="Diisikan otomatis saat transaksi ditandai ke campaign ini; validator tetap bisa mengubahnya."
          error={fields.defaultDonationType}
          onChange={event => update({ defaultDonationType: event.target.value })}
        />
        <TextField
          label="Kode unik nominal"
          name="uniqueCode"
          inputMode="numeric"
          maxLength={2}
          value={form.uniqueCode}
          hint="Dua digit terakhir nominal transfer, mis. 53 untuk Rp100.053. Kosongkan kalau tidak ada."
          error={fields.uniqueCode}
          onChange={event => update({ uniqueCode: event.target.value.replace(/\D/g, '') })}
        />
        {campaign && (
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={event => update({ isActive: event.target.checked })}
              className="mt-0.5 size-4 accent-emerald-700"
            />
            <span>
              <span className="block font-medium text-slate-900">Campaign aktif</span>
              <span className="block text-slate-600">
                Campaign nonaktif tidak bisa dipilih untuk transaksi baru.
                {campaign.transactionCount > 0 && ` ${campaign.transactionCount} transaksi yang sudah memakainya tetap tersimpan.`}
              </span>
            </span>
          </label>
        )}

        <div className="sticky -bottom-4 -mx-5 -mb-4 flex flex-col-reverse gap-3 border-t border-slate-200 bg-white px-5 py-4 sm:flex-row sm:justify-end">
          <Button tone="ghost" onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" tone="primary" busy={submit.status === 'busy'} busyLabel="Menyimpan…">
            {campaign ? 'Simpan perubahan' : 'Tambah campaign'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

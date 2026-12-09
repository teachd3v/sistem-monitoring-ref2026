'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import type { ManagedCampaign } from '@/server/repositories/period-setup';
import type { PeriodSummary } from '@/server/services/periods';
import type { PeriodSetup } from '@/server/services/period-setup';
import { NoAccess } from '@/components/AppShell';
import { CampaignDialog } from '@/components/CampaignDialog';
import { TargetEditor } from '@/components/TargetEditor';
import { Alert, Button, Dialog, ErrorBlock, LoadingBlock, PageHeader, Section, SelectField, cx } from '@/components/ui';
import { apiPost, errorMessage } from '@/lib/api';
import { formatDate, formatNumber, formatRupiah } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useApi } from '@/lib/use-api';

const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
const TD = 'px-3 py-3 align-top text-sm text-slate-800';

export default function PeriodSetupPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useSession();
  const allowed = can('periods:manage');
  const { state, reload } = useApi<PeriodSetup>(allowed && id ? `/api/periods/${encodeURIComponent(id)}/campaigns` : null);
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<{ campaign: ManagedCampaign | null } | null>(null);
  const [activating, setActivating] = useState(false);

  if (!allowed) return <NoAccess>Halaman periode hanya untuk admin.</NoAccess>;
  const setup = state.data;
  if (!setup) {
    return state.status === 'error' ? <ErrorBlock message={state.message} onRetry={reload} /> : <LoadingBlock label="Memuat periode…" />;
  }
  const { period, campaigns, targets } = setup;
  const activeCampaigns = campaigns.filter(campaign => campaign.isActive).length;

  return (
    <div className="space-y-6">
      <Link href="/periode" className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-800 underline">
        <span aria-hidden>←&nbsp;</span>Semua periode
      </Link>
      <PageHeader
        title={`Kelola ${period.name}`}
        description={`${period.code} · ${formatDate(period.startsOn)} – ${formatDate(period.endsOn)} · Target ${formatRupiah(period.targetAmount)}`}
        leading={period.logoUrl ? <img src={period.logoUrl} alt="" className="h-14 w-auto max-w-40 shrink-0 object-contain" /> : undefined}
        actions={
          period.isActive ? (
            <span className="inline-flex min-h-11 items-center gap-1 rounded-full bg-emerald-100 px-3 text-sm font-semibold text-emerald-900 ring-1 ring-emerald-300">
              <span aria-hidden>✓</span>Periode aktif
            </span>
          ) : (
            <Button tone="primary" onClick={() => setActivating(true)}>
              Jadikan periode aktif
            </Button>
          )
        }
      />

      <div aria-live="polite">
        {notice && (
          <Alert
            tone="success"
            action={
              <Button tone="ghost" onClick={() => setNotice('')} className="self-start">
                Tutup
              </Button>
            }
          >
            {notice}
          </Alert>
        )}
      </div>

      <Section
        title={`Campaign (${activeCampaigns} aktif)`}
        description="Pilihan campaign saat validasi transaksi, dan dasar tebakan otomatis saat upload rekening koran."
        actions={
          <Button tone="primary" onClick={() => setDialog({ campaign: null })}>
            Tambah campaign
          </Button>
        }
      >
        <CopyCampaigns periodId={period.id} onCopied={message => { setNotice(message); reload(); }} />
        {campaigns.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">
            Belum ada campaign. Salin dari periode sebelumnya, atau tambah satu per satu.
          </p>
        ) : (
          <CampaignList campaigns={campaigns} onEdit={campaign => setDialog({ campaign })} />
        )}
      </Section>

      <Section
        title="Target mingguan"
        description="Target kumulatif sampai akhir tiap pekan, dipakai grafik capaian per pekan di dashboard."
      >
        <TargetEditor key={period.id} period={period} targets={targets} onSaved={reload} />
      </Section>

      {dialog && (
        <CampaignDialog
          key={dialog.campaign?.id ?? 'baru'}
          periodId={period.id}
          periodName={period.name}
          campaign={dialog.campaign}
          onClose={() => setDialog(null)}
          onSaved={message => {
            setDialog(null);
            setNotice(message);
            reload();
          }}
        />
      )}
      {activating && (
        <ActivateDialog
          period={{ ...period, campaignCount: activeCampaigns, targetCount: targets.length }}
          onClose={() => setActivating(false)}
        />
      )}
    </div>
  );
}

function CampaignList({ campaigns, onEdit }: { campaigns: ManagedCampaign[]; onEdit: (campaign: ManagedCampaign) => void }) {
  const { reference, organName } = useSession();
  const typeLabel = (code: string) => reference.donationTypes.find(type => type.code === code)?.label ?? code;
  const status = (campaign: ManagedCampaign) => (
    <span
      className={cx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1',
        campaign.isActive ? 'bg-emerald-100 text-emerald-900 ring-emerald-300' : 'bg-slate-100 text-slate-700 ring-slate-300',
      )}
    >
      <span aria-hidden>{campaign.isActive ? '✓' : '–'}</span>
      {campaign.isActive ? 'Aktif' : 'Nonaktif'}
    </span>
  );
  return (
    <>
      {/* Layar sempit: kartu, supaya tombol Ubah tidak tersembunyi di tabel yang digeser. */}
      <ul className="mt-4 divide-y divide-slate-100 md:hidden">
        {campaigns.map(campaign => (
          <li key={campaign.id} className="flex items-start justify-between gap-3 py-3 text-sm">
            <div className="min-w-0 space-y-1">
              <p className="font-medium text-slate-900">{campaign.name}</p>
              <p className="text-slate-600">
                {organName(campaign.organId)} · {typeLabel(campaign.defaultDonationType)}
                {campaign.uniqueCode && ` · kode ${campaign.uniqueCode}`}
              </p>
              <p className="flex flex-wrap items-center gap-2 text-slate-600">
                {status(campaign)} {formatNumber(campaign.transactionCount)} transaksi
              </p>
            </div>
            <Button onClick={() => onEdit(campaign)} className="shrink-0">
              Ubah<span className="sr-only"> {campaign.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      <div className="relative mt-4 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[720px] divide-y divide-slate-200">
          <thead>
            <tr>
              <th className={TH}>Campaign</th>
              <th className={TH}>Organ</th>
              <th className={TH}>Jenis donasi</th>
              <th className={TH}>Kode unik</th>
              <th className={TH}>Status</th>
              <th className={`${TH} text-right`}>Transaksi</th>
              <th className={TH}>
                <span className="sr-only">Aksi</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {campaigns.map(campaign => (
              <tr key={campaign.id}>
                <td className={`${TD} font-medium`}>{campaign.name}</td>
                <td className={TD}>{organName(campaign.organId)}</td>
                <td className={TD}>{typeLabel(campaign.defaultDonationType)}</td>
                <td className={`${TD} font-mono`}>{campaign.uniqueCode ?? <span className="font-sans text-slate-500">–</span>}</td>
                <td className={TD}>{status(campaign)}</td>
                <td className={`${TD} text-right tabular-nums`}>{formatNumber(campaign.transactionCount)}</td>
                <td className={`${TD} text-right`}>
                  <Button onClick={() => onEdit(campaign)} className="whitespace-nowrap">
                    Ubah<span className="sr-only"> {campaign.name}</span>
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function CopyCampaigns({ periodId, onCopied }: { periodId: string; onCopied: (message: string) => void }) {
  const { reference } = useSession();
  const sources = reference.periods.filter(period => period.id !== periodId);
  const [from, setFrom] = useState('');
  const [status, setStatus] = useState<{ kind: 'idle' } | { kind: 'busy' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  if (sources.length === 0) return null;

  async function copy() {
    if (!from) {
      setStatus({ kind: 'error', message: 'Pilih periode sumber dulu.' });
      return;
    }
    setStatus({ kind: 'busy' });
    try {
      const result = await apiPost<{ copied: number; skipped: number; codesCleared: number }>(
        `/api/periods/${encodeURIComponent(periodId)}/campaigns/copy`,
        { fromPeriodId: from },
      );
      setStatus({ kind: 'idle' });
      const parts = [`${result.copied} campaign disalin.`];
      if (result.skipped > 0) parts.push(`${result.skipped} dilewati karena namanya sudah ada.`);
      if (result.codesCleared > 0) parts.push(`${result.codesCleared} kode unik dikosongkan karena sudah dipakai; isi ulang lewat Ubah.`);
      onCopied(parts.join(' '));
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error) });
    }
  }

  return (
    <div className="space-y-2 rounded-lg bg-slate-50 p-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="sm:w-80">
          <SelectField
            label="Salin campaign aktif dari"
            markOptional={false}
            placeholder="Pilih periode"
            value={from}
            options={sources.map(period => ({ value: period.id, label: period.name }))}
            onChange={event => setFrom(event.target.value)}
          />
        </div>
        <Button busy={status.kind === 'busy'} busyLabel="Menyalin…" onClick={copy}>
          Salin campaign
        </Button>
      </div>
      <p className="text-sm text-slate-600">Nama yang sudah ada dilewati, jadi aman diulang. Transaksi tidak ikut disalin.</p>
      {status.kind === 'error' && (
        <p role="alert" className="text-sm font-medium text-red-700">
          {status.message}
        </p>
      )}
    </div>
  );
}

function ActivateDialog({ period, onClose }: { period: Pick<PeriodSummary, 'id' | 'name' | 'campaignCount' | 'targetCount'>; onClose: () => void }) {
  const { reference } = useSession();
  const [status, setStatus] = useState<{ kind: 'idle' } | { kind: 'busy' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const ready = period.campaignCount > 0;

  async function activate() {
    setStatus({ kind: 'busy' });
    try {
      await apiPost(`/api/periods/${encodeURIComponent(period.id)}/activate`, {});
      // Muat ulang penuh: periode aktif dipakai di seluruh aplikasi (menu, header, filter).
      window.location.assign('/periode');
    } catch (error) {
      setStatus({ kind: 'error', message: errorMessage(error) });
    }
  }

  return (
    <Dialog open title={`Jadikan ${period.name} periode aktif?`} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <p>Mulai sekarang, untuk semua pengguna:</p>
        <ul className="list-disc space-y-1 pl-5 text-slate-700">
          <li>Upload rekening koran dan laporan event/kemitraan masuk ke {period.name}.</li>
          <li>Dashboard, transaksi, header, halaman login, dan favicon memakai periode ini.</li>
          <li>{reference.period.name} tidak aktif lagi, tapi datanya tetap ada dan bisa dipilih di dashboard.</li>
        </ul>
        <ul className="space-y-1">
          <li className={ready ? 'text-emerald-800' : 'text-red-700'}>
            <span aria-hidden>{ready ? '✓ ' : '✕ '}</span>
            {ready ? `${period.campaignCount} campaign aktif` : 'Belum ada campaign aktif (wajib)'}
          </li>
          <li className={period.targetCount > 0 ? 'text-emerald-800' : 'text-amber-900'}>
            <span aria-hidden>{period.targetCount > 0 ? '✓ ' : '! '}</span>
            {period.targetCount > 0 ? `${period.targetCount} target mingguan` : 'Belum ada target mingguan; grafik per pekan di dashboard akan kosong'}
          </li>
        </ul>
        <p className="text-slate-600">Bisa dikembalikan kapan saja dengan mengaktifkan {reference.period.name} lagi.</p>
        {status.kind === 'error' && (
          <Alert tone="error" title="Periode belum diaktifkan">
            {status.message}
          </Alert>
        )}
        <div className="flex flex-col-reverse gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:justify-end">
          <Button tone="ghost" onClick={onClose}>
            Batal
          </Button>
          {ready && (
            <Button tone="primary" busy={status.kind === 'busy'} busyLabel="Mengaktifkan…" onClick={activate}>
              Ya, jadikan aktif
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}

'use client';

import { useState } from 'react';
import type { TransactionItem } from '@/server/repositories/transactions';
import { NoAccess } from '@/components/AppShell';
import { TransactionDialog, type TransactionMode } from '@/components/TransactionDialog';
import { Alert, Button, EmptyState, ErrorBlock, LoadingBlock, PageHeader, Pagination, SelectField, StatusBadge, TextField, cx } from '@/components/ui';
import { STATUS_LABELS, formatDateTime, formatRupiah } from '@/lib/format';
import { useSession } from '@/lib/session';
import { useApi, useDebounced } from '@/lib/use-api';

type StatusFilter = keyof typeof STATUS_LABELS | 'all';

interface TransactionPage {
  items: TransactionItem[];
  page: number;
  total: number;
  totalPages: number;
}

const STATUS_TABS: { value: StatusFilter; label: string }[] = [
  { value: 'pending', label: STATUS_LABELS.pending },
  { value: 'review', label: STATUS_LABELS.review },
  { value: 'validated', label: STATUS_LABELS.validated },
  { value: 'rejected', label: STATUS_LABELS.rejected },
  { value: 'all', label: 'Semua' },
];

const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
const TD = 'px-3 py-3 align-top text-sm text-slate-800';

export default function ValidationPage() {
  const session = useSession();
  const { reference, can, user } = session;
  const [status, setStatus] = useState<StatusFilter>(can('transactions:validate') ? 'pending' : 'all');
  const [search, setSearch] = useState('');
  const [campaign, setCampaign] = useState('');
  const [organ, setOrgan] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<{ transaction: TransactionItem; mode: TransactionMode } | null>(null);
  const [notice, setNotice] = useState('');
  const query = useDebounced(search.trim());

  const { state, reload } = useApi<TransactionPage>(can('transactions:read') ? '/api/transactions' : null, {
    period: reference.period.code,
    status: status === 'all' ? null : status,
    q: query,
    campaign,
    organ,
    page,
  });

  if (!can('transactions:read')) return <NoAccess />;

  const resetPage = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setPage(1);
  };
  const data = state.data;
  const filtered = Boolean(query || campaign || organ);
  const canValidate = can('transactions:validate');

  function actionFor(item: TransactionItem): { label: string; mode: TransactionMode } | null {
    if (!canValidate) return null;
    if (item.status === 'pending' || item.status === 'review') return { label: 'Periksa', mode: 'validate' };
    if (item.status === 'rejected') return { label: 'Batalkan penolakan', mode: 'reopen' };
    if (item.status === 'validated' && can('transactions:reopen')) return { label: 'Buka ulang', mode: 'reopen' };
    return null;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transaksi"
        description={
          canValidate
            ? `Periksa mutasi rekening koran ${reference.period.name}, pastikan campaign-nya benar, lalu validasi. Hanya transaksi tervalidasi yang dihitung di dashboard.`
            : `Daftar mutasi rekening koran ${reference.period.name} beserta status validasinya.`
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

      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <div role="group" aria-label="Status transaksi" className="flex flex-wrap gap-2">
          {STATUS_TABS.map(tab => (
            <button
              key={tab.value}
              type="button"
              aria-pressed={status === tab.value}
              onClick={() => resetPage(setStatus)(tab.value)}
              className={cx(
                'min-h-11 rounded-full border px-4 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700',
                status === tab.value ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-700 hover:bg-slate-50',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-2">
            <TextField
              label="Cari donatur, keterangan, atau FT Number"
              markOptional={false}
              type="search"
              maxLength={40}
              value={search}
              onChange={event => resetPage(setSearch)(event.target.value)}
            />
          </div>
          <SelectField
            label="Campaign"
            markOptional={false}
            value={campaign}
            placeholder="Semua campaign"
            options={reference.campaigns.map(item => ({ value: item.id, label: item.name }))}
            onChange={event => resetPage(setCampaign)(event.target.value)}
          />
          {!(user.role === 'viewer' && user.organId) && (
            <SelectField
              label="Organ program"
              markOptional={false}
              value={organ}
              placeholder="Semua organ"
              options={reference.organs.map(item => ({ value: item.id, label: item.name }))}
              onChange={event => resetPage(setOrgan)(event.target.value)}
            />
          )}
        </div>
      </div>

      {state.status === 'error' && <ErrorBlock message={state.message} onRetry={reload} />}
      {!data && state.status === 'loading' && <LoadingBlock rows={8} />}

      {data && data.items.length === 0 && (
        <EmptyState
          title={
            filtered ? 'Tidak ada transaksi yang cocok' : status === 'pending' ? 'Semua transaksi sudah diperiksa' : `Tidak ada transaksi berstatus ${STATUS_TABS.find(tab => tab.value === status)?.label.toLowerCase()}`
          }
        >
          {filtered ? 'Coba kata kunci lain atau hapus filter campaign dan organ.' : null}
        </EmptyState>
      )}

      {data && data.items.length > 0 && (
        <div aria-busy={state.status === 'loading'} className="rounded-xl border border-slate-200 bg-white">
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[860px] divide-y divide-slate-200">
              <thead>
                <tr>
                  <th className={TH}>Tanggal</th>
                  <th className={TH}>Donatur · keterangan</th>
                  <th className={`${TH} text-right`}>Nominal</th>
                  <th className={TH}>Campaign</th>
                  <th className={TH}>Status</th>
                  {canValidate && (
                    <th className={TH}>
                      <span className="sr-only">Aksi</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map(item => {
                  const action = actionFor(item);
                  return (
                    <tr key={item.id}>
                      <td className={`${TD} whitespace-nowrap`}>
                        {formatDateTime(item.transactedAt)}
                        <p className="text-xs text-slate-500">{item.sourceOrgan.name}</p>
                      </td>
                      <td className={`${TD} max-w-xs`}>
                        <p className="font-medium">{item.donorName || <span className="text-slate-500">Hamba Allah</span>}</p>
                        <p className="break-words text-slate-600">{item.description}</p>
                        <p className="font-mono text-xs text-slate-500">{item.ftNumber}</p>
                      </td>
                      <td className={`${TD} whitespace-nowrap text-right font-semibold tabular`}>{formatRupiah(item.amount)}</td>
                      <td className={TD}>
                        {item.campaign ? item.campaign.name : <span className="text-slate-500">Belum ditentukan</span>}
                        {item.programOrgan && <p className="text-xs text-slate-500">{item.programOrgan.name}</p>}
                      </td>
                      <td className={TD}>
                        <StatusBadge status={item.status} />
                        {item.reviewNote && <p className="mt-1 max-w-48 break-words text-xs text-slate-600">{item.reviewNote}</p>}
                        {item.validatedBy && item.status === 'validated' && <p className="mt-1 text-xs text-slate-500">oleh {item.validatedBy}</p>}
                      </td>
                      {canValidate && (
                        <td className={`${TD} text-right`}>
                          {action && (
                            <Button tone={action.mode === 'validate' ? 'primary' : 'secondary'} onClick={() => setOpen({ transaction: item, mode: action.mode })} className="whitespace-nowrap">
                              {action.label}
                              <span className="sr-only"> transaksi {item.donorName || item.ftNumber}</span>
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="px-4 pb-4">
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} label="transaksi" />
          </div>
        </div>
      )}

      {open && (
        <TransactionDialog
          transaction={open.transaction}
          initialMode={open.mode}
          onClose={() => setOpen(null)}
          onDone={message => {
            setOpen(null);
            setNotice(message);
            reload();
          }}
        />
      )}
    </div>
  );
}

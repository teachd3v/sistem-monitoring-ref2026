'use client';

import { useId, useRef, useState, useSyncExternalStore } from 'react';
import { NoAccess } from '@/components/AppShell';
import { EventPanel, PartnershipPanel } from '@/components/dashboard/ActivityPanels';
import { DonationPanel, type DonationFilters } from '@/components/dashboard/DonationPanel';
import { Alert, Button, PageHeader, SelectField, TextField, cx } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { downloadPeriodExcel } from '@/lib/export-excel';
import { formatDate } from '@/lib/format';
import { useSession } from '@/lib/session';

const TABS = [
  { id: 'donasi', label: 'Donasi' },
  { id: 'event', label: 'Event' },
  { id: 'kemitraan', label: 'Kemitraan' },
] as const;
type TabId = (typeof TABS)[number]['id'];

const ALL_TABS: readonly TabId[] = TABS.map(tab => tab.id);
const DONATION_ONLY: readonly TabId[] = ['donasi'];

// `replaceState` tidak memicu event apa pun, jadi pendengar diberi tahu manual.
const tabListeners = new Set<() => void>();
function subscribeTab(listener: () => void) {
  tabListeners.add(listener);
  window.addEventListener('popstate', listener);
  return () => {
    tabListeners.delete(listener);
    window.removeEventListener('popstate', listener);
  };
}
const readTabParam = () => new URLSearchParams(window.location.search).get('tab');

/**
 * Tab aktif disimpan di `?tab=` supaya bisa dibagikan dan bertahan saat dimuat ulang.
 * Server selalu merender tab Donasi; tab dari URL dipakai setelah hydrate.
 */
function useTabInUrl(allowed: readonly TabId[]) {
  const requested = useSyncExternalStore(subscribeTab, readTabParam, () => null);
  const tab = allowed.find(id => id === requested) ?? 'donasi';

  const select = (next: TabId) => {
    const url = new URL(window.location.href);
    if (next === 'donasi') url.searchParams.delete('tab');
    else url.searchParams.set('tab', next);
    window.history.replaceState(window.history.state, '', url);
    tabListeners.forEach(listener => listener());
  };
  return [tab, select] as const;
}

export default function DashboardPage() {
  const session = useSession();
  const { reference, user } = session;
  const initial: DonationFilters = { period: reference.period.code, from: '', to: '', campaign: '', organ: '' };
  const [filters, setFilters] = useState<DonationFilters>(initial);
  const [exporting, setExporting] = useState<{ status: 'idle' | 'busy' } | { status: 'error'; message: string }>({ status: 'idle' });
  const canSeeActivities = session.can('activities:read');
  const tabs = canSeeActivities ? TABS : TABS.filter(tab => tab.id === 'donasi');
  const [tab, selectTab] = useTabInUrl(canSeeActivities ? ALL_TABS : DONATION_ONLY);
  // Panel dimuat saat tab pertama kali dibuka, lalu tetap terpasang supaya pindah tab tidak memuat ulang.
  const [opened, setOpened] = useState<ReadonlySet<TabId>>(new Set());
  if (!opened.has(tab)) setOpened(new Set([...opened, tab]));
  const tabRefs = useRef(new Map<TabId, HTMLButtonElement>());
  const baseId = useId();

  if (!session.can('dashboard:read')) return <NoAccess />;

  const set = (key: keyof DonationFilters) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setFilters(current => ({ ...current, [key]: event.target.value, ...(key === 'period' ? { campaign: '', from: '', to: '' } : {}) }));
  const isFiltered = Boolean(filters.from || filters.to || filters.campaign || filters.organ || filters.period !== initial.period);
  const viewingOtherPeriod = filters.period !== reference.period.code;
  const period = reference.periods.find(item => item.code === filters.period) ?? reference.period;
  const scopedOrgan = user.role === 'viewer' && user.organId;
  // Event dan kemitraan tidak terhubung ke campaign, jadi filter campaign tidak berlaku di sana.
  const activityFilters = { period: filters.period, organ: filters.organ || null, from: filters.from || null, to: filters.to || null };
  const activityFiltered = Boolean(filters.from || filters.to || filters.organ || filters.period !== initial.period);

  async function exportExcel() {
    setExporting({ status: 'busy' });
    try {
      await downloadPeriodExcel(filters.period);
      setExporting({ status: 'idle' });
    } catch (error) {
      setExporting({ status: 'error', message: errorMessage(error) });
    }
  }

  function onTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    const index = tabs.findIndex(item => item.id === tab);
    const targets: Record<string, number> = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 };
    if (!(event.key in targets)) return;
    event.preventDefault();
    const target = tabs[(targets[event.key] + tabs.length) % tabs.length];
    selectTab(target.id);
    tabRefs.current.get(target.id)?.focus();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Dashboard ${period.name}`}
        description={`${formatDate(period.startsOn)} – ${formatDate(period.endsOn)}`}
        // Logo periode aktif sudah ada di header; logo di sini muncul saat melihat periode lain,
        // dan selalu ikut tercetak karena header aplikasi tidak dicetak.
        leading={
          period.logoUrl ? (
            <img
              src={period.logoUrl}
              alt=""
              height={56}
              className={cx('h-14 w-auto max-w-40 shrink-0 object-contain', viewingOtherPeriod ? 'block' : 'hidden print:block')}
            />
          ) : undefined
        }
        actions={
          <>
            <Button onClick={exportExcel} busy={exporting.status === 'busy'} busyLabel="Menyiapkan file…">
              Unduh Excel
            </Button>
            <Button onClick={() => window.print()}>Cetak atau simpan PDF</Button>
          </>
        }
      />

      {exporting.status === 'error' && (
        <Alert tone="error" title="File Excel gagal dibuat">
          {exporting.message}
        </Alert>
      )}

      <form
        aria-label="Filter dashboard"
        onSubmit={event => event.preventDefault()}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-6 print:hidden"
      >
        <SelectField label="Periode" markOptional={false} value={filters.period} onChange={set('period')} options={reference.periods.map(item => ({ value: item.code, label: item.name }))} />
        <TextField label="Dari tanggal" markOptional={false} type="date" value={filters.from} onChange={set('from')} max={filters.to || undefined} />
        <TextField label="Sampai tanggal" markOptional={false} type="date" value={filters.to} onChange={set('to')} min={filters.from || undefined} />
        {tab === 'donasi' && (
          <SelectField
            label="Campaign"
            markOptional={false}
            value={filters.campaign}
            onChange={set('campaign')}
            placeholder="Semua campaign"
            disabled={viewingOtherPeriod}
            hint={viewingOtherPeriod ? 'Pilihan campaign hanya untuk periode aktif.' : undefined}
            options={reference.campaigns.map(campaign => ({ value: campaign.id, label: campaign.name }))}
          />
        )}
        {!scopedOrgan && (
          <SelectField
            label="Organ program"
            markOptional={false}
            value={filters.organ}
            onChange={set('organ')}
            placeholder="Semua organ"
            options={reference.organs.map(organ => ({ value: organ.id, label: organ.name }))}
          />
        )}
        <div className="flex items-end">
          <Button onClick={() => setFilters(initial)} disabled={!isFiltered} className="w-full">
            Hapus filter
          </Button>
        </div>
      </form>

      {tabs.length > 1 && (
        <div role="tablist" aria-label="Jenis data dashboard" className="flex gap-1 border-b border-slate-200 print:hidden">
          {tabs.map(item => {
            const selected = item.id === tab;
            return (
              <button
                key={item.id}
                ref={element => {
                  if (element) tabRefs.current.set(item.id, element);
                  else tabRefs.current.delete(item.id);
                }}
                type="button"
                role="tab"
                id={`${baseId}-tab-${item.id}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel-${item.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(item.id)}
                onKeyDown={onTabKeyDown}
                className={
                  '-mb-px min-h-11 border-b-2 px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-700 ' +
                  (selected ? 'border-emerald-700 text-emerald-900' : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900')
                }
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}

      {tabs.map(item => (
        <div
          key={item.id}
          role={tabs.length > 1 ? 'tabpanel' : undefined}
          id={`${baseId}-panel-${item.id}`}
          aria-labelledby={tabs.length > 1 ? `${baseId}-tab-${item.id}` : undefined}
          hidden={item.id !== tab}
        >
          {opened.has(item.id) && item.id === 'donasi' && <DonationPanel filters={filters} isFiltered={isFiltered} />}
          {opened.has(item.id) && item.id === 'event' && <EventPanel filters={activityFilters} isFiltered={activityFiltered} />}
          {opened.has(item.id) && item.id === 'kemitraan' && <PartnershipPanel filters={activityFilters} isFiltered={activityFiltered} />}
        </div>
      ))}
    </div>
  );
}

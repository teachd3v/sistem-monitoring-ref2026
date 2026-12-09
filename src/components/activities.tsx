'use client';

import { useState } from 'react';
import type { AttachmentItem, EventItem, PartnershipItem } from '@/server/repositories/activities';
import { formatBytes, formatDate } from '@/lib/format';
import { useApi, useDebounced } from '@/lib/use-api';
import { Button, Dialog, EmptyState, ErrorBlock, LoadingBlock, Pagination, TextField } from './ui';

interface PagedList<T> {
  items: T[];
  page: number;
  total: number;
  totalPages: number;
}

const fileUrl = (key: string) => `/api/files/${key.split('/').map(encodeURIComponent).join('/')}`;
const isImage = (file: AttachmentItem) => file.contentType.startsWith('image/');

/** Galeri lampiran: gambar bisa digeser satu per satu, berkas lain dibuka di tab baru. */
function AttachmentViewer({ title, files, onClose }: { title: string; files: AttachmentItem[]; onClose: () => void }) {
  const images = files.filter(isImage);
  const others = files.filter(file => !isImage(file));
  const [index, setIndex] = useState(0);
  const current = images[index];

  return (
    <Dialog open title={title} description={`${files.length} lampiran`} onClose={onClose} size="xl">
      {current && (
        <figure className="space-y-3">
          <div className="flex h-[60dvh] items-center justify-center rounded-lg bg-slate-900">
            <img src={fileUrl(current.key)} alt={current.originalName ?? `Dokumentasi ${index + 1}`} className="max-h-full max-w-full object-contain" />
          </div>
          <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-700">
            <span aria-live="polite">
              Foto {index + 1} dari {images.length}
              {current.originalName ? ` · ${current.originalName}` : ''}
            </span>
            {images.length > 1 && (
              <span className="flex gap-2">
                <Button onClick={() => setIndex((index - 1 + images.length) % images.length)}>← Foto sebelumnya</Button>
                <Button onClick={() => setIndex((index + 1) % images.length)}>Foto berikutnya →</Button>
              </span>
            )}
          </figcaption>
        </figure>
      )}
      {others.length > 0 && (
        <ul className="mt-4 space-y-2">
          {others.map(file => (
            <li key={file.id}>
              <a href={fileUrl(file.key)} target="_blank" rel="noreferrer" className="font-medium text-emerald-800 underline">
                {file.originalName ?? 'Dokumen'}
              </a>{' '}
              <span className="text-sm text-slate-500">({formatBytes(file.sizeBytes)}, terbuka di tab baru)</span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

function AttachmentCell({ title, files }: { title: string; files: AttachmentItem[] }) {
  const [open, setOpen] = useState(false);
  if (files.length === 0) return <span className="text-slate-400">Tidak ada</span>;
  const cover = files.find(isImage);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex min-h-11 items-center gap-2 rounded-md text-left text-sm font-medium text-emerald-800 focus-visible:outline-2 focus-visible:outline-emerald-700"
      >
        {cover && <img src={`${fileUrl(cover.key)}?size=thumb`} alt="" loading="lazy" width={40} height={40} className="size-10 rounded object-cover ring-1 ring-slate-200" />}
        <span className="underline group-hover:no-underline">Lihat {files.length} lampiran</span>
      </button>
      {open && <AttachmentViewer title={title} files={files} onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchBox({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <div className="mb-4 max-w-sm print:hidden">
      <TextField label={label} markOptional={false} type="search" value={value} maxLength={40} onChange={event => onChange(event.target.value)} />
    </div>
  );
}

/** Filter dari dashboard: periode, organ, dan rentang tanggal kegiatan. */
export interface ActivityFilters {
  period: string;
  organ: string | null;
  from: string | null;
  to: string | null;
}

function useActivityList<T>(path: string, filters: ActivityFilters) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  // Filter berubah: kembali ke halaman 1 supaya tidak terjebak di halaman yang sudah tidak ada.
  const filterKey = JSON.stringify(filters);
  const [seenFilterKey, setSeenFilterKey] = useState(filterKey);
  if (seenFilterKey !== filterKey) {
    setSeenFilterKey(filterKey);
    setPage(1);
  }
  const query = useDebounced(search.trim());
  const { state, reload } = useApi<PagedList<T>>(path, { ...filters, q: query, page, pageSize: 10 });
  return {
    state,
    reload,
    page,
    setPage,
    search,
    setSearch: (value: string) => {
      setSearch(value);
      setPage(1);
    },
  };
}

const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-600';
const TD = 'px-3 py-3 align-top text-sm text-slate-800';

export function EventTable({ filters }: { filters: ActivityFilters }) {
  const list = useActivityList<EventItem>('/api/events', filters);
  const data = list.state.data;
  return (
    <div>
      <SearchBox label="Cari event, lokasi, atau PIC" value={list.search} onChange={list.setSearch} />
      {list.state.status === 'error' && <ErrorBlock message={list.state.message} onRetry={list.reload} />}
      {!data && list.state.status === 'loading' && <LoadingBlock />}
      {data && data.items.length === 0 && (
        <EmptyState title={list.search ? 'Tidak ada event yang cocok' : 'Belum ada event yang dilaporkan'}>
          {list.search ? 'Coba kata kunci lain.' : 'Event yang dilaporkan lewat menu Lapor event akan muncul di sini.'}
        </EmptyState>
      )}
      {data && data.items.length > 0 && (
        <div aria-busy={list.state.status === 'loading'} className="overflow-x-auto">
          <table className="w-full min-w-[640px] divide-y divide-slate-200">
            <thead>
              <tr>
                <th className={TH}>Tanggal</th>
                <th className={TH}>Event</th>
                <th className={TH}>Peserta</th>
                <th className={TH}>Organ · PIC</th>
                <th className={TH}>Dokumentasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map(item => (
                <tr key={item.id}>
                  <td className={`${TD} whitespace-nowrap`}>{formatDate(item.heldOn)}</td>
                  <td className={TD}>
                    <p className="font-medium">{item.name}</p>
                    <p className="text-slate-500">{item.location}</p>
                  </td>
                  <td className={TD}>{item.participants}</td>
                  <td className={TD}>
                    <p>{item.organ.name}</p>
                    <p className="text-slate-500">{item.picName}</p>
                  </td>
                  <td className={TD}>
                    <AttachmentCell title={item.name} files={item.attachments} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={list.setPage} label="event" />
        </div>
      )}
    </div>
  );
}

export function PartnershipTable({ filters }: { filters: ActivityFilters }) {
  const list = useActivityList<PartnershipItem>('/api/partnerships', filters);
  const data = list.state.data;
  return (
    <div>
      <SearchBox label="Cari mitra atau PIC" value={list.search} onChange={list.setSearch} />
      {list.state.status === 'error' && <ErrorBlock message={list.state.message} onRetry={list.reload} />}
      {!data && list.state.status === 'loading' && <LoadingBlock />}
      {data && data.items.length === 0 && (
        <EmptyState title={list.search ? 'Tidak ada kemitraan yang cocok' : 'Belum ada kemitraan yang dilaporkan'}>
          {list.search ? 'Coba kata kunci lain.' : 'Kemitraan yang dilaporkan lewat menu Lapor kemitraan akan muncul di sini.'}
        </EmptyState>
      )}
      {data && data.items.length > 0 && (
        <div aria-busy={list.state.status === 'loading'} className="overflow-x-auto">
          <table className="w-full min-w-[640px] divide-y divide-slate-200">
            <thead>
              <tr>
                <th className={TH}>Tanggal</th>
                <th className={TH}>Mitra</th>
                <th className={TH}>Organ · PIC</th>
                <th className={TH}>Dokumen kerja sama</th>
                <th className={TH}>Dokumentasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map(item => (
                <tr key={item.id}>
                  <td className={`${TD} whitespace-nowrap`}>{formatDate(item.agreedOn)}</td>
                  <td className={`${TD} font-medium`}>{item.partnerName}</td>
                  <td className={TD}>
                    <p>{item.organ.name}</p>
                    <p className="text-slate-500">{item.picName}</p>
                  </td>
                  <td className={TD}>
                    <AttachmentCell title={`Dokumen kerja sama ${item.partnerName}`} files={item.attachments.filter(file => file.kind === 'agreement')} />
                  </td>
                  <td className={TD}>
                    <AttachmentCell title={`Dokumentasi ${item.partnerName}`} files={item.attachments.filter(file => file.kind === 'documentation')} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={list.setPage} label="kemitraan" />
        </div>
      )}
    </div>
  );
}

// Ekspor satu periode ke Excel (3 sheet) langsung di browser.
import type { EventItem, PartnershipItem } from '@/server/repositories/activities';
import type { TransactionItem } from '@/server/repositories/transactions';
import { apiGet } from './api';
import { CATEGORY_LABELS, DONOR_TYPE_LABELS, METHOD_LABELS, STATUS_LABELS } from './format';

interface ExportData {
  period: { code: string; name: string };
  transactions: TransactionItem[];
  events: EventItem[];
  partnerships: PartnershipItem[];
}

const header = (titles: string[]) => titles.map(value => ({ value, fontWeight: 'bold' as const }));
const label = <T extends Record<string, string>>(labels: T, key: string | null) => (key ? (labels[key as keyof T] ?? key) : '');
const fileLink = (key: string) => `${window.location.origin}/api/files/${key}`;

export async function downloadPeriodExcel(periodCode: string) {
  const [{ default: writeXlsxFile }, data] = await Promise.all([
    import('write-excel-file/browser'),
    apiGet<ExportData>('/api/export', { period: periodCode }),
  ]);

  const transactions = [
    header(['Tanggal', 'FT Number', 'Donatur', 'Keterangan', 'Nominal', 'Status', 'Organ sumber', 'Campaign', 'Organ program', 'Jenis donasi', 'Tipe donatur', 'Kategori', 'Metode', 'Divalidasi oleh', 'Catatan']),
    ...data.transactions.map(item => [
      item.transactedAt,
      item.ftNumber,
      item.donorName,
      item.description,
      { value: item.amount, type: Number, format: '#,##0' },
      STATUS_LABELS[item.status],
      item.sourceOrgan.name,
      item.campaign?.name ?? '',
      item.programOrgan?.name ?? '',
      item.donationTypeCode ?? '',
      label(DONOR_TYPE_LABELS, item.donorType),
      label(CATEGORY_LABELS, item.category),
      label(METHOD_LABELS, item.method),
      item.validatedBy ?? '',
      item.reviewNote ?? '',
    ]),
  ];

  const events = [
    header(['Tanggal', 'Nama event', 'Lokasi', 'Peserta', 'Organ', 'PIC', 'Dokumentasi']),
    ...data.events.map(item => [
      item.heldOn,
      item.name,
      item.location,
      item.participants,
      item.organ.name,
      item.picName,
      item.attachments.map(file => fileLink(file.key)).join('\n'),
    ]),
  ];

  const partnerships = [
    header(['Tanggal kesepakatan', 'Mitra', 'Organ', 'PIC', 'Dokumen kerja sama', 'Dokumentasi']),
    ...data.partnerships.map(item => [
      item.agreedOn,
      item.partnerName,
      item.organ.name,
      item.picName,
      item.attachments.filter(file => file.kind === 'agreement').map(file => fileLink(file.key)).join('\n'),
      item.attachments.filter(file => file.kind === 'documentation').map(file => fileLink(file.key)).join('\n'),
    ]),
  ];

  await writeXlsxFile([
    { sheet: 'Transaksi', data: transactions, columns: [20, 14, 24, 40, 14, 12, 18, 30, 18, 16, 12, 10, 10, 18, 30].map(width => ({ width })), stickyRowsCount: 1 },
    { sheet: 'Event', data: events, columns: [12, 32, 24, 20, 18, 18, 60].map(width => ({ width })), stickyRowsCount: 1 },
    { sheet: 'Kemitraan', data: partnerships, columns: [14, 32, 18, 18, 60, 60].map(width => ({ width })), stickyRowsCount: 1 },
  ]).toFile(`monitoring-${data.period.code.toLowerCase()}.xlsx`);
}

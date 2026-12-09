const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
const number = new Intl.NumberFormat('id-ID');
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });

export const formatRupiah = (value: number) => rupiah.format(value);
export const formatNumber = (value: number) => number.format(value);
/** "1,4 M", "649,5 jt": untuk sumbu grafik. */
export const formatCompactRupiah = (value: number) => `Rp${compact.format(value)}`;
export const formatPercent = (value: number) => `${number.format(value)}%`;

// Tanggal di database adalah tanggal lokal tanpa zona waktu, jadi diformat sebagai UTC
// supaya tidak bergeser mengikuti zona waktu browser.
const dateFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayMonth = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateTimeFormat = new Intl.DateTimeFormat('id-ID', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});

const asUtc = (value: string) => new Date(`${value.slice(0, 10)}T${value.length > 10 ? value.slice(11, 19) : '00:00:00'}Z`);

/** '2026-03-05' → '5 Mar 2026' */
export const formatDate = (value: string) => dateFormat.format(asUtc(value));
/** '2026-03-05' → '5 Mar' */
export const formatDayMonth = (value: string) => dayMonth.format(asUtc(value));
/** '2026-03-05 10:30:00' → 'Kam, 5 Mar 2026, 10.30' */
export const formatDateTime = (value: string) => dateTimeFormat.format(asUtc(value));
/** Timestamp sistem ISO UTC → waktu Jakarta. */
export const formatTimestamp = (iso: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' }).format(new Date(iso));

export const formatBytes = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export const STATUS_LABELS = {
  pending: 'Menunggu',
  review: 'Perlu dicek',
  validated: 'Tervalidasi',
  rejected: 'Ditolak',
} as const;

export const DONOR_TYPE_LABELS = { individu: 'Individu', corporate: 'Corporate' } as const;
export const CATEGORY_LABELS = { uang: 'Uang', barang: 'Barang' } as const;
export const METHOD_LABELS = { transfer: 'Transfer', tunai: 'Tunai' } as const;

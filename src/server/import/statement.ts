// Parser baris rekening koran. Fungsi murni supaya mudah dites.

export type DateOrder = 'dmy' | 'mdy';

/** Tanggal & jam lokal tanpa zona waktu. */
export interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const MONTH_NAMES: Record<string, number> = {
  januari: 1, jan: 1, january: 1,
  februari: 2, feb: 2, february: 2, pebruari: 2,
  maret: 3, mar: 3, march: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, jun: 6, june: 6,
  juli: 7, jul: 7, july: 7,
  agustus: 8, agu: 8, agt: 8, aug: 8, august: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, okt: 10, oct: 10, october: 10,
  november: 11, nov: 11, nopember: 11,
  desember: 12, des: 12, dec: 12, december: 12,
};

function isValidDate(year: number, month: number, day: number) {
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseTime(raw: string | undefined): [number, number, number] | null {
  if (!raw) return [0, 0, 0];
  const match = raw.trim().match(/^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s*([AaPp][Mm])?$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = Number(match[3] ?? 0);
  const meridiem = match[4]?.toLowerCase();
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  }
  if (hour > 23 || minute > 59 || second > 59) return null;
  return [hour, minute, second];
}

export type ParsedDate =
  | { kind: 'exact'; value: LocalDateTime }
  /** D/M atau M/D yang keduanya ≤ 12: urutan ditentukan per file. */
  | { kind: 'ambiguous'; first: number; second: number; year: number; time: [number, number, number] }
  | { kind: 'invalid' };

/**
 * Format yang didukung (boleh diawali nama hari, mis. "Kamis, "):
 *   2/20/2026 6:55:00 AM · 05/03/2026 14:00 · 05-03-2026 · 2026-03-05 10:00:00 · 5 Maret 2026
 */
export function parseStatementDate(input: string): ParsedDate {
  const text = input.trim().replace(/^[A-Za-z]+,\s*/, '').replace(/\s+/g, ' ');
  if (!text) return { kind: 'invalid' };

  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](.+))?$/);
  if (iso) {
    const [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    const time = parseTime(iso[4]);
    if (!time || !isValidDate(year, month, day)) return { kind: 'invalid' };
    return { kind: 'exact', value: { year, month, day, hour: time[0], minute: time[1], second: time[2] } };
  }

  const numeric = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?: (.+))?$/);
  if (numeric) {
    const [first, second, year] = [Number(numeric[1]), Number(numeric[2]), Number(numeric[3])];
    const time = parseTime(numeric[4]);
    if (!time) return { kind: 'invalid' };
    if (first > 12 || second > 12) {
      const [day, month] = first > 12 ? [first, second] : [second, first];
      if (!isValidDate(year, month, day)) return { kind: 'invalid' };
      return { kind: 'exact', value: { year, month, day, hour: time[0], minute: time[1], second: time[2] } };
    }
    if (!isValidDate(year, first, second) && !isValidDate(year, second, first)) return { kind: 'invalid' };
    return { kind: 'ambiguous', first, second, year, time };
  }

  const named = text.match(/^(\d{1,2}) ([A-Za-z]+)\.? (\d{4})(?: (.+))?$/);
  if (named) {
    const month = MONTH_NAMES[named[2].toLowerCase()];
    const [day, year] = [Number(named[1]), Number(named[3])];
    const time = parseTime(named[4]);
    if (!month || !time || !isValidDate(year, month, day)) return { kind: 'invalid' };
    return { kind: 'exact', value: { year, month, day, hour: time[0], minute: time[1], second: time[2] } };
  }

  return { kind: 'invalid' };
}

/** Bentuk 'D/M' vs 'M/D' yang dipakai baris bertanggal pasti (mis. 25/02 → dmy). */
export function impliedOrder(input: string): DateOrder | null {
  const text = input.trim().replace(/^[A-Za-z]+,\s*/, '');
  const numeric = text.match(/^(\d{1,2})[/-](\d{1,2})[/-]\d{4}/);
  if (!numeric) return null;
  const [first, second] = [Number(numeric[1]), Number(numeric[2])];
  if (first > 12 && second <= 12) return 'dmy';
  if (second > 12 && first <= 12) return 'mdy';
  return null;
}

export function resolveDate(parsed: ParsedDate, order: DateOrder): LocalDateTime | null {
  if (parsed.kind === 'exact') return parsed.value;
  if (parsed.kind === 'invalid') return null;
  const [day, month] = order === 'dmy' ? [parsed.first, parsed.second] : [parsed.second, parsed.first];
  if (!isValidDate(parsed.year, month, day)) return null;
  const [hour, minute, second] = parsed.time;
  return { year: parsed.year, month, day, hour, minute, second };
}

const pad = (value: number) => String(value).padStart(2, '0');

export function formatLocalDateTime(value: LocalDateTime): string {
  return `${value.year}-${pad(value.month)}-${pad(value.day)} ${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}`;
}

/** 0 = Minggu ... 5 = Jumat. */
export function dayOfWeek(value: LocalDateTime): number {
  return new Date(Date.UTC(value.year, value.month - 1, value.day)).getUTCDay();
}

/**
 * Nominal rupiah bulat. Menerima 259045, 259045.00, 259,045.00, 1.000.000, Rp 1.000.000,00.
 * Sen selain ,00/.00 ditolak karena transfer rupiah selalu bulat.
 */
export function parseStatementAmount(input: string): number | null {
  const text = input.trim().replace(/^Rp\.?\s*/i, '').replace(/\s/g, '');
  let integer: string | null = null;
  let fraction = '';

  let match = text.match(/^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/);
  if (match) {
    integer = match[1].replaceAll(',', '');
    fraction = match[2] ?? '';
  } else if ((match = text.match(/^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/))) {
    integer = match[1].replaceAll('.', '');
    fraction = match[2] ?? '';
  }
  if (integer === null || /[1-9]/.test(fraction)) return null;
  const amount = Number(integer);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

/** "Keterangan - Nama Donatur": dipisah di tanda strip terakhir. */
export function splitDescription(input: string): { description: string; donorName: string } {
  const text = input.trim();
  const index = text.lastIndexOf('-');
  if (index === -1) return { description: text, donorName: '' };
  return { description: text.slice(0, index).trim(), donorName: text.slice(index + 1).trim() };
}

const FT_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

/** Kode FT 9 karakter untuk bank yang tidak mencantumkan FT Number. */
export function generateFtNumber(random: (size: number) => Uint8Array = size => crypto.getRandomValues(new Uint8Array(size))): string {
  // 252 = kelipatan 36 terbesar di bawah 256, supaya distribusinya rata.
  let result = '';
  while (result.length < 9) {
    for (const byte of random(16)) {
      if (byte < 252 && result.length < 9) result += FT_ALPHABET[byte % 36];
    }
  }
  return result;
}

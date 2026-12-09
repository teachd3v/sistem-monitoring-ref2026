import { invalidInput } from './errors';
import { fitsLikeLimit } from './repositories/like';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_SEARCH_LENGTH = 40;

/**
 * 'YYYY-MM-DD' yang benar-benar ada di kalender. Date.parse saja tidak cukup:
 * '2026-02-30' tetap dianggap valid oleh V8.
 */
export function isCalendarDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export function optionalText(params: URLSearchParams, name: string): string | null {
  const value = params.get(name)?.trim();
  return value ? value : null;
}

export function optionalDate(params: URLSearchParams, name: string): string | null {
  const value = optionalText(params, name);
  if (value === null) return null;
  if (!isCalendarDate(value)) {
    throw invalidInput('Format tanggal harus YYYY-MM-DD.', { [name]: 'Tanggal tidak valid.' });
  }
  return value;
}

export function optionalEnum<T extends string>(params: URLSearchParams, name: string, allowed: readonly T[]): T | null {
  const value = optionalText(params, name);
  if (value === null) return null;
  if (!allowed.includes(value as T)) {
    throw invalidInput(`Nilai ${name} tidak dikenal.`, { [name]: `Pilih salah satu: ${allowed.join(', ')}.` });
  }
  return value as T;
}

export function searchTerm(params: URLSearchParams, name = 'q'): string | null {
  const value = optionalText(params, name);
  if (value === null) return null;
  // D1 juga membatasi pola LIKE maksimal 50 byte (setelah wildcard & escape).
  if (value.length > MAX_SEARCH_LENGTH || !fitsLikeLimit(value)) {
    throw invalidInput(`Kata kunci maksimal ${MAX_SEARCH_LENGTH} karakter.`, { [name]: 'Kata kunci terlalu panjang.' });
  }
  return value;
}

export function pagination(params: URLSearchParams) {
  const page = Number(params.get('page') ?? '1');
  const pageSize = Number(params.get('pageSize') ?? String(DEFAULT_PAGE_SIZE));
  if (!Number.isInteger(page) || page < 1) throw invalidInput('Nomor halaman tidak valid.');
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    throw invalidInput(`Jumlah baris per halaman harus 1–${MAX_PAGE_SIZE}.`);
  }
  return { page, pageSize, limit: pageSize, offset: (page - 1) * pageSize };
}

export function dateRange(params: URLSearchParams) {
  const from = optionalDate(params, 'from');
  const to = optionalDate(params, 'to');
  if (from && to && from > to) {
    throw invalidInput('Tanggal awal harus sebelum tanggal akhir.', { from: 'Tanggal awal lebih besar dari tanggal akhir.' });
  }
  return { from, to };
}

/** Ambil field teks dari body JSON. */
export function bodyText(body: Record<string, unknown>, name: string, options: { required?: boolean; max?: number } = {}) {
  const raw = body[name];
  if (raw !== undefined && raw !== null && typeof raw !== 'string') {
    throw invalidInput('Data yang dikirim tidak valid.', { [name]: 'Harus berupa teks.' });
  }
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) {
    if (options.required) throw invalidInput('Ada isian wajib yang masih kosong.', { [name]: 'Wajib diisi.' });
    return null;
  }
  if (options.max && value.length > options.max) {
    throw invalidInput('Ada isian yang terlalu panjang.', { [name]: `Maksimal ${options.max} karakter.` });
  }
  return value;
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw invalidInput('Body request harus JSON.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalidInput('Body request harus objek JSON.');
  return body as Record<string, unknown>;
}

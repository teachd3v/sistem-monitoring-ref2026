import type { CurrentUser } from '../auth/permissions';
import { AppError, invalidInput, notFound } from '../errors';
import { autoTag, type AutoTag } from '../import/auto-tag';
import {
  formatLocalDateTime,
  generateFtNumber,
  impliedOrder,
  parseStatementAmount,
  parseStatementDate,
  resolveDate,
  splitDescription,
  type DateOrder,
  type LocalDateTime,
} from '../import/statement';
import { findPeriod, type Period } from '../repositories/periods';
import { listCampaigns } from '../repositories/reference';
import { existingFtNumbers, insertImportedTransactions, type NewTransaction } from '../repositories/transactions';
import { can, forbidden } from './access-scope';
import type { Clock } from './transactions';

export const MAX_IMPORT_ROWS = 1000;
const MAX_FT_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 500;

export interface StatementRowInput {
  /** Nomor baris di file (header = baris 1), untuk pesan error. */
  line: number;
  date: string;
  description: string;
  amount: string;
  ftNumber: string;
}

export interface ImportRequest {
  sourceOrganId: string;
  dateOrder: DateOrder | null;
  fileName: string | null;
  rows: StatementRowInput[];
  /** true = hanya periksa dan tampilkan pratinjau, tidak menyimpan. */
  dryRun: boolean;
}

export interface PreviewRow {
  line: number;
  ftNumber: string;
  ftGenerated: boolean;
  transactedAt: string;
  donorName: string;
  description: string;
  amount: number;
  tag: AutoTag & { campaignName: string | null };
}

export interface RowError {
  line: number;
  ftNumber: string;
  message: string;
}

const DATE_ORDERS = ['dmy', 'mdy'] as const;
const LABEL: Record<DateOrder, string> = { dmy: 'hari/bulan/tahun', mdy: 'bulan/hari/tahun' };

function readRequest(body: Record<string, unknown>): ImportRequest {
  const sourceOrganId = typeof body.sourceOrganId === 'string' ? body.sourceOrganId.trim() : '';
  if (!sourceOrganId) throw invalidInput('Pilih organ PIC finance dulu.', { sourceOrganId: 'Wajib dipilih.' });

  const dateOrder = body.dateOrder ?? null;
  if (dateOrder !== null && !DATE_ORDERS.includes(dateOrder as DateOrder)) {
    throw invalidInput('Format tanggal tidak dikenal.', { dateOrder: 'Pilih hari/bulan/tahun atau bulan/hari/tahun.' });
  }

  if (!Array.isArray(body.rows) || body.rows.length === 0) {
    throw invalidInput('File tidak berisi baris data.', { file: 'Tidak ada baris data di bawah header.' });
  }
  if (body.rows.length > MAX_IMPORT_ROWS) {
    throw invalidInput(`Maksimal ${MAX_IMPORT_ROWS} baris per upload. Pecah file menjadi beberapa bagian.`, {
      file: `File berisi ${body.rows.length} baris.`,
    });
  }

  const rows = body.rows.map((raw, index): StatementRowInput => {
    const row = (raw ?? {}) as Record<string, unknown>;
    const text = (key: string) => (typeof row[key] === 'string' || typeof row[key] === 'number' ? String(row[key]) : '');
    return {
      line: Number.isInteger(row.line) ? (row.line as number) : index + 2,
      date: text('date'),
      description: text('description'),
      amount: text('amount'),
      ftNumber: text('ftNumber'),
    };
  });

  return {
    sourceOrganId,
    dateOrder: dateOrder as DateOrder | null,
    fileName: typeof body.fileName === 'string' ? body.fileName.slice(0, 200) : null,
    rows,
    dryRun: body.dryRun === true,
  };
}

function inPeriod(value: LocalDateTime, period: Period) {
  const day = formatLocalDateTime(value).slice(0, 10);
  return day >= period.startsOn && day <= period.endsOn;
}

/**
 * Tentukan urutan hari/bulan untuk tanggal seperti 03/01/2026. Baris yang pasti
 * (mis. 25/02/2026) menentukan urutan untuk seluruh file; kalau semua ambigu,
 * dipilih urutan yang membuat semua tanggal masuk periode.
 */
export function chooseDateOrder(dates: string[], requested: DateOrder | null, period: Period): DateOrder | null {
  const implied = new Set(dates.map(impliedOrder).filter((order): order is DateOrder => order !== null));
  if (implied.size > 1) {
    throw invalidInput('Format tanggal di file campur: ada yang hari/bulan dan ada yang bulan/hari. Samakan dulu formatnya.', {
      file: 'Format tanggal tidak konsisten.',
    });
  }
  const [fromFile] = implied;
  if (fromFile && requested && fromFile !== requested) {
    throw invalidInput(`Tanggal di file ini jelas berformat ${LABEL[fromFile]}, bukan ${LABEL[requested]}.`, {
      dateOrder: `Pilih ${LABEL[fromFile]}.`,
    });
  }
  if (fromFile || requested) return fromFile ?? requested;

  const parsed = dates.map(parseStatementDate);
  if (!parsed.some(date => date.kind === 'ambiguous')) return null;

  const fits = DATE_ORDERS.filter(order =>
    parsed.every(date => {
      const value = resolveDate(date, order);
      return date.kind === 'invalid' || (value !== null && inPeriod(value, period));
    }),
  );
  if (fits.length === 1) return fits[0];
  throw invalidInput('Tidak bisa memastikan format tanggal (mis. 03/01/2026 bisa 3 Januari atau 1 Maret). Pilih formatnya.', {
    dateOrder: 'Pilih format tanggal yang dipakai di file.',
  });
}

export async function importStatement(
  db: D1Database,
  user: CurrentUser,
  body: Record<string, unknown>,
  clock: Clock = { now: () => new Date().toISOString(), newId: () => crypto.randomUUID() },
) {
  if (!can(user, 'transactions:import')) throw forbidden();
  const request = readRequest(body);
  if (user.role === 'finance' && user.organId && user.organId !== request.sourceOrganId) {
    throw new AppError('forbidden', 'Kamu hanya bisa mengunggah rekening koran organmu sendiri.');
  }

  const period = await findPeriod(db);
  if (!period) throw new AppError('conflict', 'Belum ada periode kampanye yang aktif. Hubungi admin.');

  const organ = await db
    .prepare('SELECT id, code FROM organs WHERE id = ? AND is_active = 1')
    .bind(request.sourceOrganId)
    .first<{ id: string; code: string }>();
  if (!organ) throw notFound('Organ');

  const campaigns = await listCampaigns(db, period.id);
  const campaignNames = new Map(campaigns.map(campaign => [campaign.id, campaign.name]));
  const dateOrder = chooseDateOrder(request.rows.map(row => row.date), request.dateOrder, period);

  const errors: RowError[] = [];
  const rows: PreviewRow[] = [];
  const inFileDuplicates: { line: number; ftNumber: string }[] = [];
  const seen = new Set<string>();

  for (const row of request.rows) {
    let ftNumber = row.ftNumber.trim();
    let ftGenerated = false;
    if (!ftNumber) {
      do ftNumber = generateFtNumber();
      while (seen.has(ftNumber));
      ftGenerated = true;
    }
    const fail = (message: string) => errors.push({ line: row.line, ftNumber: ftGenerated ? '' : ftNumber, message });

    if (ftNumber.length > MAX_FT_LENGTH) {
      fail(`FT Number terlalu panjang (maks. ${MAX_FT_LENGTH} karakter).`);
      continue;
    }
    if (seen.has(ftNumber)) {
      inFileDuplicates.push({ line: row.line, ftNumber });
      continue;
    }
    seen.add(ftNumber);

    if (!row.date.trim()) {
      fail('Kolom Date kosong.');
      continue;
    }
    const date = resolveDate(parseStatementDate(row.date), dateOrder ?? 'mdy');
    if (!date) {
      fail(`Format Date tidak dikenali: "${row.date.trim()}". Contoh: 2/20/2026 6:55:00 AM, 2026-02-20 06:55:00, 20 Februari 2026.`);
      continue;
    }
    if (!inPeriod(date, period)) {
      fail(`Tanggal ${formatLocalDateTime(date).slice(0, 10)} di luar periode ${period.name} (${period.startsOn} s.d. ${period.endsOn}).`);
      continue;
    }

    if (!row.amount.trim()) {
      fail('Kolom Amount kosong.');
      continue;
    }
    const amount = parseStatementAmount(row.amount);
    if (amount === null) {
      fail(`Amount tidak valid: "${row.amount.trim()}". Isi angka rupiah bulat, mis. 259045 atau 259,045.00.`);
      continue;
    }

    if (row.description.length > MAX_DESCRIPTION_LENGTH) {
      fail(`Description terlalu panjang (maks. ${MAX_DESCRIPTION_LENGTH} karakter).`);
      continue;
    }
    const { description, donorName } = splitDescription(row.description);
    const tag = autoTag({ amount, rawDescription: row.description, transactedAt: date, sourceOrgan: organ, campaigns });

    rows.push({
      line: row.line,
      ftNumber,
      ftGenerated,
      transactedAt: formatLocalDateTime(date),
      donorName,
      description,
      amount,
      tag: { ...tag, campaignName: tag.campaignId ? (campaignNames.get(tag.campaignId) ?? null) : null },
    });
  }

  const existing = await existingFtNumbers(db, rows.filter(row => !row.ftGenerated).map(row => row.ftNumber));
  const newRows = rows.filter(row => !existing.has(row.ftNumber));
  const summary = {
    totalRows: request.rows.length,
    readyRows: errors.length === 0 ? newRows.length : 0,
    inserted: 0,
    dbDuplicates: rows.filter(row => existing.has(row.ftNumber)).map(row => ({ line: row.line, ftNumber: row.ftNumber })),
    inFileDuplicates,
    autoGenerated: rows.filter(row => row.ftGenerated).map(row => ({ line: row.line, ftNumber: row.ftNumber })),
    errors,
  };
  const result = { period: { code: period.code, name: period.name }, dateOrder, rows: newRows, summary };

  // Satu baris salah = seluruh file ditolak, supaya tidak ada upload setengah jadi.
  if (errors.length > 0) return { ...result, status: 'invalid' as const };
  if (request.dryRun || newRows.length === 0) return { ...result, status: request.dryRun ? ('preview' as const) : ('imported' as const) };

  const now = clock.now();
  const transactions: NewTransaction[] = newRows.map(row => ({
    id: clock.newId(),
    periodId: period.id,
    ftNumber: row.ftNumber,
    transactedAt: row.transactedAt,
    donorName: row.donorName,
    description: row.description,
    amount: row.amount,
    sourceOrganId: organ.id,
    campaignId: row.tag.campaignId,
    programOrganId: row.tag.programOrganId,
    donationTypeCode: row.tag.donationTypeCode,
    donorType: row.tag.donorType,
    category: row.tag.category,
    method: row.tag.method,
    uniqueCode: row.tag.uniqueCode,
    createdBy: user.id,
    now,
  }));

  try {
    await insertImportedTransactions(db, transactions, {
      id: clock.newId(),
      userId: user.id,
      details: {
        fileName: request.fileName,
        sourceOrganId: organ.id,
        inserted: transactions.length,
        dbDuplicates: summary.dbDuplicates.length,
        inFileDuplicates: inFileDuplicates.length,
      },
      now,
    });
  } catch (error) {
    // FT Number yang sama bisa masuk lewat upload lain di antara pengecekan dan penyimpanan.
    if (error instanceof Error && /UNIQUE constraint failed: transactions\.ft_number/.test(error.message)) {
      throw new AppError('conflict', 'Sebagian FT Number baru saja diunggah orang lain. Upload ulang file ini; baris yang sudah ada akan dilewati.');
    }
    throw error;
  }

  return { ...result, status: 'imported' as const, summary: { ...summary, inserted: transactions.length } };
}

export type ImportResult = Awaited<ReturnType<typeof importStatement>>;

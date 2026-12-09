import type { CurrentUser } from '../auth/permissions';
import { AppError, invalidInput, notFound } from '../errors';
import { bodyText, isCalendarDate } from '../input';
import type { TransactionStatus } from '../repositories/dashboard';
import { findPeriod, findPeriodById } from '../repositories/periods';
import { donationTypeExists, findCampaign, organExists } from '../repositories/reference';
import {
  applyStatusTransition,
  applyTransactionEdit,
  findTransaction,
  listTransactions,
  type StatusChange,
  type TransactionListFilter,
} from '../repositories/transactions';
import { can, forbidden, scopedOrganIdFor } from './access-scope';

export const TRANSACTION_STATUSES = ['pending', 'review', 'validated', 'rejected'] as const;
export const DONOR_TYPES = ['individu', 'corporate'] as const;
export const CATEGORIES = ['uang', 'barang'] as const;
export const METHODS = ['transfer', 'tunai'] as const;

export interface Clock {
  now(): string;
  newId(): string;
}

const systemClock: Clock = {
  now: () => new Date().toISOString(),
  newId: () => crypto.randomUUID(),
};

export interface TransactionListQuery extends Omit<TransactionListFilter, 'periodId' | 'programOrganId'> {
  periodCode?: string | null;
  organId?: string | null;
}

export async function listTransactionsFor(
  db: D1Database,
  user: CurrentUser,
  query: TransactionListQuery,
  page: { page: number; pageSize: number; limit: number; offset: number },
) {
  if (!can(user, 'transactions:read')) throw forbidden();
  const period = await findPeriod(db, query.periodCode);
  if (!period) throw notFound('Periode');

  const { items, total } = await listTransactions(
    db,
    {
      periodId: period.id,
      from: query.from,
      to: query.to,
      campaignId: query.campaignId,
      programOrganId: scopedOrganIdFor(user, query.organId),
      status: query.status,
      search: query.search,
    },
    page,
  );
  return {
    items,
    page: page.page,
    pageSize: page.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / page.pageSize)),
  };
}

function oneOf<T extends string>(body: Record<string, unknown>, name: string, allowed: readonly T[]): T {
  const value = bodyText(body, name, { required: true });
  if (!allowed.includes(value as T)) {
    throw invalidInput('Ada pilihan yang tidak valid.', { [name]: `Pilih salah satu: ${allowed.join(', ')}.` });
  }
  return value as T;
}

async function loadForChange(db: D1Database, user: CurrentUser, id: string, permission: 'transactions:validate' | 'transactions:edit') {
  if (!can(user, permission)) throw forbidden();
  const transaction = await findTransaction(db, id);
  if (!transaction) throw notFound('Transaksi');
  return transaction;
}

async function commit(
  db: D1Database,
  user: CurrentUser,
  clock: Clock,
  params: {
    id: string;
    expectedUpdatedAt: string;
    fromStatuses: TransactionStatus[];
    change: StatusChange;
    action: string;
    details: Record<string, unknown>;
  },
) {
  const ok = await applyStatusTransition(db, {
    id: params.id,
    fromStatuses: params.fromStatuses,
    expectedUpdatedAt: params.expectedUpdatedAt,
    change: params.change,
    now: clock.now(),
    audit: { id: clock.newId(), userId: user.id, action: params.action, details: params.details },
  });
  if (!ok) {
    throw new AppError(
      'conflict',
      'Transaksi ini baru saja diubah orang lain. Muat ulang untuk melihat data terbaru.',
    );
  }
  const updated = await findTransaction(db, params.id);
  if (!updated) throw notFound('Transaksi');
  const { periodId: _periodId, ...item } = updated;
  return item;
}

/** Validasi transaksi: lengkapi tag lalu tandai tervalidasi. */
export async function validateTransaction(
  db: D1Database,
  user: CurrentUser,
  id: string,
  body: Record<string, unknown>,
  clock: Clock = systemClock,
) {
  const transaction = await loadForChange(db, user, id, 'transactions:validate');
  const expectedUpdatedAt = bodyText(body, 'updatedAt', { required: true })!;
  const campaignId = bodyText(body, 'campaignId', { required: true })!;
  const donorType = oneOf(body, 'donorType', DONOR_TYPES);
  const category = oneOf(body, 'category', CATEGORIES);
  const method = oneOf(body, 'method', METHODS);

  const campaign = await findCampaign(db, campaignId);
  if (!campaign || campaign.periodId !== transaction.periodId) {
    throw invalidInput('Campaign tidak ada di periode transaksi ini.', { campaignId: 'Pilih campaign yang tersedia.' });
  }
  // Organ pelaksana dan jenis donasi mengikuti campaign kalau tidak diisi.
  const programOrganId = bodyText(body, 'programOrganId') ?? campaign.organId;
  if (!(await organExists(db, programOrganId))) {
    throw invalidInput('Organ pelaksana tidak dikenal.', { programOrganId: 'Pilih organ yang tersedia.' });
  }
  const donationTypeCode = bodyText(body, 'donationTypeCode') ?? campaign.defaultDonationType;
  if (!(await donationTypeExists(db, donationTypeCode))) {
    throw invalidInput('Jenis donasi tidak dikenal.', { donationTypeCode: 'Pilih jenis donasi yang tersedia.' });
  }

  const now = clock.now();
  return commit(db, user, { ...clock, now: () => now }, {
    id,
    expectedUpdatedAt,
    fromStatuses: ['pending', 'review'],
    change: {
      status: 'validated',
      campaign_id: campaign.id,
      program_organ_id: programOrganId,
      donation_type_code: donationTypeCode,
      donor_type: donorType,
      category,
      method,
      review_note: null,
      validated_by: user.id,
      validated_at: now,
    },
    action: 'transaction.validate',
    details: { from: transaction.status, campaignId: campaign.id, programOrganId, donationTypeCode, donorType, category, method },
  });
}

/** Tandai perlu dicek ulang, dengan catatan wajib. */
export async function markTransactionForReview(
  db: D1Database,
  user: CurrentUser,
  id: string,
  body: Record<string, unknown>,
  clock: Clock = systemClock,
) {
  const transaction = await loadForChange(db, user, id, 'transactions:validate');
  const expectedUpdatedAt = bodyText(body, 'updatedAt', { required: true })!;
  const note = bodyText(body, 'note', { required: true, max: 500 })!;
  return commit(db, user, clock, {
    id,
    expectedUpdatedAt,
    fromStatuses: ['pending', 'review'],
    change: { status: 'review', review_note: note },
    action: 'transaction.review',
    details: { from: transaction.status, note },
  });
}

/** Tolak transaksi (bukan donasi kampanye, duplikat, dsb). */
export async function rejectTransaction(
  db: D1Database,
  user: CurrentUser,
  id: string,
  body: Record<string, unknown>,
  clock: Clock = systemClock,
) {
  const transaction = await loadForChange(db, user, id, 'transactions:validate');
  const expectedUpdatedAt = bodyText(body, 'updatedAt', { required: true })!;
  const reason = bodyText(body, 'reason', { max: 500 });
  return commit(db, user, clock, {
    id,
    expectedUpdatedAt,
    fromStatuses: ['pending', 'review'],
    change: { status: 'rejected', review_note: reason },
    action: 'transaction.reject',
    details: { from: transaction.status, reason },
  });
}

/**
 * Kembalikan transaksi ke pending. Membatalkan penolakan boleh dilakukan validator;
 * membuka ulang transaksi tervalidasi hanya admin, dengan alasan wajib.
 */
export async function reopenTransaction(
  db: D1Database,
  user: CurrentUser,
  id: string,
  body: Record<string, unknown>,
  clock: Clock = systemClock,
) {
  const transaction = await loadForChange(db, user, id, 'transactions:validate');
  if (transaction.status === 'validated' && !can(user, 'transactions:reopen')) throw forbidden();
  if (transaction.status !== 'validated' && transaction.status !== 'rejected') {
    throw new AppError('conflict', 'Transaksi ini belum final, jadi tidak perlu dibuka ulang.');
  }
  const expectedUpdatedAt = bodyText(body, 'updatedAt', { required: true })!;
  const reason = bodyText(body, 'reason', { required: transaction.status === 'validated', max: 500 });
  return commit(db, user, clock, {
    id,
    expectedUpdatedAt,
    fromStatuses: [transaction.status],
    change: { status: 'pending', review_note: null, validated_by: null, validated_at: null },
    action: 'transaction.reopen',
    details: { from: transaction.status, reason },
  });
}

const LOCAL_DATETIME = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;

/** 'YYYY-MM-DDTHH:MM' (input datetime-local) atau 'YYYY-MM-DD HH:MM:SS' → format simpan. */
function parseLocalDateTime(value: string): string | null {
  const match = value.match(LOCAL_DATETIME);
  if (!match || !isCalendarDate(match[1])) return null;
  const [hour, minute, second] = [match[2], match[3], match[4] ?? '00'];
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return null;
  return `${match[1]} ${hour}:${minute}:${second}`;
}

/** Koreksi tanggal, donatur, keterangan, atau nominal yang salah terbaca saat upload. */
export async function editTransaction(
  db: D1Database,
  user: CurrentUser,
  id: string,
  body: Record<string, unknown>,
  clock: Clock = systemClock,
) {
  const transaction = await loadForChange(db, user, id, 'transactions:edit');
  if (transaction.status !== 'pending' && transaction.status !== 'review') {
    throw new AppError('conflict', 'Transaksi yang sudah final tidak bisa diedit. Buka ulang dulu kalau perlu dikoreksi.');
  }
  const expectedUpdatedAt = bodyText(body, 'updatedAt', { required: true })!;

  const transactedAt = parseLocalDateTime(bodyText(body, 'transactedAt', { required: true })!);
  if (!transactedAt) {
    throw invalidInput('Tanggal transaksi tidak valid.', { transactedAt: 'Isi tanggal dan jam yang benar.' });
  }
  const period = await findPeriodById(db, transaction.periodId);
  const day = transactedAt.slice(0, 10);
  if (period && (day < period.startsOn || day > period.endsOn)) {
    throw invalidInput('Tanggal di luar periode kampanye.', {
      transactedAt: `Harus antara ${period.startsOn} dan ${period.endsOn}.`,
    });
  }

  const donorName = bodyText(body, 'donorName', { max: 200 }) ?? '';
  const description = bodyText(body, 'description', { max: 500 }) ?? '';
  const amount = body.amount;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw invalidInput('Nominal tidak valid.', { amount: 'Isi angka rupiah bulat lebih dari 0.' });
  }

  const before = {
    transactedAt: transaction.transactedAt,
    donorName: transaction.donorName,
    description: transaction.description,
    amount: transaction.amount,
  };
  const after = { transactedAt, donorName, description, amount };
  const changed = Object.fromEntries(
    Object.entries(after)
      .filter(([key, value]) => before[key as keyof typeof before] !== value)
      .map(([key, value]) => [key, { from: before[key as keyof typeof before], to: value }]),
  );

  const now = clock.now();
  const ok = await applyTransactionEdit(db, {
    id,
    expectedUpdatedAt,
    ...after,
    now,
    audit: { id: clock.newId(), userId: user.id, details: changed },
  });
  if (!ok) {
    throw new AppError('conflict', 'Transaksi ini baru saja diubah orang lain. Muat ulang untuk melihat data terbaru.');
  }
  const updated = await findTransaction(db, id);
  if (!updated) throw notFound('Transaksi');
  const { periodId: _periodId, ...item } = updated;
  return item;
}

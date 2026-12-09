import type { CurrentUser } from '../auth/permissions';
import { AppError, invalidInput, notFound } from '../errors';
import { bodyText } from '../input';
import type { TransactionStatus } from '../repositories/dashboard';
import { findPeriod } from '../repositories/periods';
import { donationTypeExists, findCampaign, organExists } from '../repositories/reference';
import {
  applyStatusTransition,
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

async function loadForChange(db: D1Database, user: CurrentUser, id: string, permission: 'transactions:validate' | 'transactions:reopen') {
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

/** Kembalikan transaksi tervalidasi/ditolak ke pending. Hanya admin. */
export async function reopenTransaction(
  db: D1Database,
  user: CurrentUser,
  id: string,
  body: Record<string, unknown>,
  clock: Clock = systemClock,
) {
  const transaction = await loadForChange(db, user, id, 'transactions:reopen');
  const expectedUpdatedAt = bodyText(body, 'updatedAt', { required: true })!;
  const reason = bodyText(body, 'reason', { required: true, max: 500 })!;
  return commit(db, user, clock, {
    id,
    expectedUpdatedAt,
    fromStatuses: ['validated', 'rejected'],
    change: { status: 'pending', review_note: null, validated_by: null, validated_at: null },
    action: 'transaction.reopen',
    details: { from: transaction.status, reason },
  });
}

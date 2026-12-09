import type { TransactionStatus } from './dashboard';
import { likePattern } from './like';
import { scopeWhere, type TransactionScope } from './transaction-scope';

export interface TransactionListFilter extends TransactionScope {
  status?: TransactionStatus | null;
  /** Dicari di nama donatur, keterangan, dan nomor FT. */
  search?: string | null;
}

export interface TransactionItem {
  id: string;
  ftNumber: string;
  transactedAt: string;
  donorName: string;
  description: string;
  amount: number;
  sourceOrgan: { id: string; name: string };
  campaign: { id: string; name: string } | null;
  programOrgan: { id: string; name: string } | null;
  donationTypeCode: string | null;
  donorType: string | null;
  category: string | null;
  method: string | null;
  uniqueCode: string | null;
  status: TransactionStatus;
  reviewNote: string | null;
  validatedBy: string | null;
  validatedAt: string | null;
  updatedAt: string;
}

interface TransactionRow {
  id: string;
  ft_number: string;
  transacted_at: string;
  donor_name: string;
  description: string;
  amount: number;
  source_organ_id: string;
  source_organ_name: string;
  campaign_id: string | null;
  campaign_name: string | null;
  program_organ_id: string | null;
  program_organ_name: string | null;
  donation_type_code: string | null;
  donor_type: string | null;
  category: string | null;
  method: string | null;
  unique_code: string | null;
  status: TransactionStatus;
  review_note: string | null;
  validator_name: string | null;
  validated_at: string | null;
  updated_at: string;
  period_id: string;
}

const SELECT_ITEM = `
  SELECT t.id, t.period_id, t.ft_number, t.transacted_at, t.donor_name, t.description, t.amount,
         t.source_organ_id, so.name AS source_organ_name,
         t.campaign_id, c.name AS campaign_name,
         t.program_organ_id, po.name AS program_organ_name,
         t.donation_type_code, t.donor_type, t.category, t.method, t.unique_code,
         t.status, t.review_note, u.display_name AS validator_name, t.validated_at, t.updated_at
  FROM transactions t
  JOIN organs so ON so.id = t.source_organ_id
  LEFT JOIN campaigns c ON c.id = t.campaign_id
  LEFT JOIN organs po ON po.id = t.program_organ_id
  LEFT JOIN users u ON u.id = t.validated_by`;

function toItem(row: TransactionRow): TransactionItem {
  return {
    id: row.id,
    ftNumber: row.ft_number,
    transactedAt: row.transacted_at,
    donorName: row.donor_name,
    description: row.description,
    amount: row.amount,
    sourceOrgan: { id: row.source_organ_id, name: row.source_organ_name },
    campaign: row.campaign_id ? { id: row.campaign_id, name: row.campaign_name ?? '' } : null,
    programOrgan: row.program_organ_id ? { id: row.program_organ_id, name: row.program_organ_name ?? '' } : null,
    donationTypeCode: row.donation_type_code,
    donorType: row.donor_type,
    category: row.category,
    method: row.method,
    uniqueCode: row.unique_code,
    status: row.status,
    reviewNote: row.review_note,
    validatedBy: row.validator_name,
    validatedAt: row.validated_at,
    updatedAt: row.updated_at,
  };
}

export async function listTransactions(
  db: D1Database,
  filter: TransactionListFilter,
  page: { limit: number; offset: number },
): Promise<{ items: TransactionItem[]; total: number }> {
  const where = scopeWhere(filter);
  const clauses = [where.sql];
  const params = [...where.params];
  if (filter.status) {
    clauses.push('t.status = ?');
    params.push(filter.status);
  }
  if (filter.search) {
    const pattern = likePattern(filter.search);
    clauses.push("(t.donor_name LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.ft_number LIKE ? ESCAPE '\\')");
    params.push(pattern, pattern, pattern);
  }
  const whereSql = clauses.join(' AND ');

  const [count, rows] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS total FROM transactions t WHERE ${whereSql}`).bind(...params),
    db
      .prepare(`${SELECT_ITEM} WHERE ${whereSql} ORDER BY t.transacted_at DESC, t.id LIMIT ? OFFSET ?`)
      .bind(...params, page.limit, page.offset),
  ]);

  return {
    total: (count.results[0] as { total: number }).total,
    items: (rows.results as TransactionRow[]).map(toItem),
  };
}

export async function findTransaction(
  db: D1Database,
  id: string,
): Promise<(TransactionItem & { periodId: string }) | null> {
  const row = await db.prepare(`${SELECT_ITEM} WHERE t.id = ?`).bind(id).first<TransactionRow>();
  return row ? { ...toItem(row), periodId: row.period_id } : null;
}

/** Kolom yang boleh diubah saat perpindahan status. */
export interface StatusChange {
  status: TransactionStatus;
  campaign_id?: string | null;
  program_organ_id?: string | null;
  donation_type_code?: string | null;
  donor_type?: string | null;
  category?: string | null;
  method?: string | null;
  review_note?: string | null;
  validated_by?: string | null;
  validated_at?: string | null;
}

const CHANGE_COLUMNS = [
  'status',
  'campaign_id',
  'program_organ_id',
  'donation_type_code',
  'donor_type',
  'category',
  'method',
  'review_note',
  'validated_by',
  'validated_at',
] as const;

export interface StatusTransition {
  id: string;
  /** Hanya berhasil kalau status saat ini salah satu dari ini. */
  fromStatuses: TransactionStatus[];
  /** updated_at yang dilihat pengguna; gagal kalau data sudah diubah orang lain. */
  expectedUpdatedAt: string;
  change: StatusChange;
  now: string;
  audit: { id: string; userId: string; action: string; details: Record<string, unknown> };
}

/**
 * Ubah status transaksi dan tulis audit log secara atomik.
 * Mengembalikan false kalau tidak ada baris yang cocok (status atau versi berubah).
 */
export async function applyStatusTransition(db: D1Database, transition: StatusTransition): Promise<boolean> {
  const columns = CHANGE_COLUMNS.filter(column => column in transition.change);
  const assignments = [...columns.map(column => `${column} = ?`), 'updated_at = ?'].join(', ');
  const values = [...columns.map(column => transition.change[column] ?? null), transition.now];
  const statusPlaceholders = transition.fromStatuses.map(() => '?').join(', ');

  const [update] = await db.batch([
    db
      .prepare(
        `UPDATE transactions SET ${assignments}
         WHERE id = ? AND updated_at = ? AND status IN (${statusPlaceholders})`,
      )
      .bind(...values, transition.id, transition.expectedUpdatedAt, ...transition.fromStatuses),
    // changes() merujuk ke UPDATE di atas: audit hanya ditulis kalau UPDATE berhasil.
    db
      .prepare(
        `INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details, created_at)
         SELECT ?, ?, ?, 'transaction', ?, ?, ? WHERE changes() = 1`,
      )
      .bind(
        transition.audit.id,
        transition.audit.userId,
        transition.audit.action,
        transition.id,
        JSON.stringify(transition.audit.details),
        transition.now,
      ),
  ]);
  return update.meta.changes === 1;
}

import { scopeWhere, type TransactionScope } from './transaction-scope';

export type TransactionStatus = 'pending' | 'review' | 'validated' | 'rejected';

export interface DashboardRows {
  statusCounts: { status: TransactionStatus; count: number; amount: number }[];
  statusBySourceOrgan: { organId: string; organName: string; status: TransactionStatus; count: number }[];
  validated: { count: number; amount: number; goodsAmount: number; donorCount: number };
  daily: { day: string; count: number; amount: number }[];
  byCampaign: { campaignId: string; campaignName: string; count: number; amount: number }[];
  byProgramOrgan: { organId: string; organName: string; count: number; amount: number }[];
  topDonors: { name: string; count: number; amount: number }[];
}

/** Semua agregat dashboard dalam satu round trip ke D1. */
export async function loadDashboardRows(db: D1Database, scope: TransactionScope): Promise<DashboardRows> {
  const where = scopeWhere(scope);
  const validated = `${where.sql} AND t.status = 'validated'`;
  const statement = (sql: string) => db.prepare(sql).bind(...where.params);

  const [statusCounts, statusBySourceOrgan, summary, daily, byCampaign, byProgramOrgan, topDonors] = await db.batch([
    statement(
      `SELECT t.status AS status, COUNT(*) AS count, COALESCE(SUM(t.amount), 0) AS amount
       FROM transactions t WHERE ${where.sql} GROUP BY t.status`,
    ),
    statement(
      `SELECT o.id AS organId, o.name AS organName, t.status AS status, COUNT(*) AS count
       FROM transactions t JOIN organs o ON o.id = t.source_organ_id
       WHERE ${where.sql} GROUP BY o.id, t.status ORDER BY o.name`,
    ),
    statement(
      `SELECT COUNT(*) AS count,
              COALESCE(SUM(t.amount), 0) AS amount,
              COALESCE(SUM(CASE WHEN t.category = 'barang' THEN t.amount END), 0) AS goodsAmount,
              COUNT(DISTINCT NULLIF(t.donor_name, '')) AS donorCount
       FROM transactions t WHERE ${validated}`,
    ),
    statement(
      `SELECT substr(t.transacted_at, 1, 10) AS day, COUNT(*) AS count, SUM(t.amount) AS amount
       FROM transactions t WHERE ${validated} GROUP BY day ORDER BY day`,
    ),
    statement(
      `SELECT c.id AS campaignId, c.name AS campaignName, COUNT(*) AS count, SUM(t.amount) AS amount
       FROM transactions t JOIN campaigns c ON c.id = t.campaign_id
       WHERE ${validated} GROUP BY c.id ORDER BY amount DESC, c.name`,
    ),
    statement(
      `SELECT o.id AS organId, o.name AS organName, COUNT(*) AS count, SUM(t.amount) AS amount
       FROM transactions t JOIN organs o ON o.id = t.program_organ_id
       WHERE ${validated} GROUP BY o.id ORDER BY amount DESC, o.name`,
    ),
    statement(
      `SELECT COALESCE(NULLIF(t.donor_name, ''), 'Hamba Allah') AS name, COUNT(*) AS count, SUM(t.amount) AS amount
       FROM transactions t WHERE ${validated} GROUP BY name ORDER BY amount DESC, name LIMIT 10`,
    ),
  ]);

  return {
    statusCounts: statusCounts.results as DashboardRows['statusCounts'],
    statusBySourceOrgan: statusBySourceOrgan.results as DashboardRows['statusBySourceOrgan'],
    validated: summary.results[0] as DashboardRows['validated'],
    daily: daily.results as DashboardRows['daily'],
    byCampaign: byCampaign.results as DashboardRows['byCampaign'],
    byProgramOrgan: byProgramOrgan.results as DashboardRows['byProgramOrgan'],
    topDonors: topDonors.results as DashboardRows['topDonors'],
  };
}

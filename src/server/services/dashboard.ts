import { can, forbidden, scopedOrganIdFor } from './access-scope';
import type { CurrentUser } from '../auth/permissions';
import { notFound } from '../errors';
import { loadDashboardRows, type TransactionStatus } from '../repositories/dashboard';
import { findPeriod, listPeriodTargets } from '../repositories/periods';

export interface DashboardQuery {
  periodCode?: string | null;
  from?: string | null;
  to?: string | null;
  campaignId?: string | null;
  organId?: string | null;
}

const STATUSES: TransactionStatus[] = ['pending', 'review', 'validated', 'rejected'];

/** Semua tanggal 'YYYY-MM-DD' dari first sampai last (inklusif). */
export function eachDay(first: string, last: string): string[] {
  const days: string[] = [];
  const cursor = new Date(`${first}T00:00:00Z`);
  const end = new Date(`${last}T00:00:00Z`);
  while (cursor <= end) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

export function percentOf(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 1000) / 10 : 0;
}

export async function getDashboard(db: D1Database, user: CurrentUser, query: DashboardQuery) {
  if (!can(user, 'dashboard:read')) throw forbidden();

  const period = await findPeriod(db, query.periodCode);
  if (!period) throw notFound('Periode');

  const organId = scopedOrganIdFor(user, query.organId);
  const scope = {
    periodId: period.id,
    from: query.from,
    to: query.to,
    campaignId: query.campaignId,
    programOrganId: organId,
  };
  const [rows, targets] = await Promise.all([loadDashboardRows(db, scope), listPeriodTargets(db, period.id)]);

  const statusCount = Object.fromEntries(STATUSES.map(status => [status, 0])) as Record<TransactionStatus, number>;
  for (const row of rows.statusCounts) statusCount[row.status] = row.count;

  const bySourceOrgan = new Map<string, { organId: string; organName: string } & Record<TransactionStatus, number>>();
  for (const row of rows.statusBySourceOrgan) {
    const entry = bySourceOrgan.get(row.organId) ?? {
      organId: row.organId,
      organName: row.organName,
      pending: 0,
      review: 0,
      validated: 0,
      rejected: 0,
    };
    entry[row.status] = row.count;
    bySourceOrgan.set(row.organId, entry);
  }

  const dailyByDay = new Map(rows.daily.map(row => [row.day, row]));
  const daily =
    rows.daily.length === 0
      ? []
      : eachDay(rows.daily[0].day, rows.daily[rows.daily.length - 1].day).map(day => ({
          date: day,
          amount: dailyByDay.get(day)?.amount ?? 0,
          count: dailyByDay.get(day)?.count ?? 0,
        }));

  const weekly = targets.map(target => {
    const cumulativeAmount = rows.daily
      .filter(row => row.day <= target.endsOn)
      .reduce((sum, row) => sum + row.amount, 0);
    return {
      label: target.label,
      startsOn: target.startsOn,
      endsOn: target.endsOn,
      cumulativeAmount,
      cumulativeTarget: target.cumulativeTarget,
      targetPercent: percentOf(target.cumulativeTarget, period.targetAmount),
      achievedPercent: percentOf(cumulativeAmount, target.cumulativeTarget),
    };
  });

  const validatedAmount = rows.validated.amount;
  return {
    period: {
      code: period.code,
      name: period.name,
      startsOn: period.startsOn,
      endsOn: period.endsOn,
      targetAmount: period.targetAmount,
    },
    filters: { from: query.from ?? null, to: query.to ?? null, campaignId: query.campaignId ?? null, organId },
    summary: {
      validatedAmount,
      cashAmount: validatedAmount - rows.validated.goodsAmount,
      goodsAmount: rows.validated.goodsAmount,
      donorCount: rows.validated.donorCount,
      transactionCount: rows.validated.count,
      targetAmount: period.targetAmount,
      progressPercent: percentOf(validatedAmount, period.targetAmount),
    },
    status: {
      total: STATUSES.reduce((sum, status) => sum + statusCount[status], 0),
      ...statusCount,
      bySourceOrgan: [...bySourceOrgan.values()],
    },
    weekly,
    daily,
    byCampaign: rows.byCampaign,
    byProgramOrgan: rows.byProgramOrgan,
    topDonors: rows.topDonors,
  };
}

export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;

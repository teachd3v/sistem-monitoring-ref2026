import type { CurrentUser } from '../auth/permissions';
import { notFound } from '../errors';
import { loadEventStats, loadPartnershipStats } from '../repositories/activity-stats';
import { findPeriod, type Period } from '../repositories/periods';
import { can, forbidden, scopedOrganIdFor } from './access-scope';
import { percentOf } from './dashboard';

export interface ActivityStatsQuery {
  periodCode?: string | null;
  from?: string | null;
  to?: string | null;
  organId?: string | null;
}

const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const dateOf = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

export interface WeekBucket {
  label: string;
  startsOn: string;
  endsOn: string;
}

/**
 * Pekan 7 hari dihitung dari tanggal mulai periode, supaya tetap jalan untuk periode
 * tanpa target pekanan. Rentang mencakup filter tanggal (atau seluruh periode) dan
 * tanggal data yang jatuh di luarnya.
 */
export function periodWeeks(period: Pick<Period, 'startsOn' | 'endsOn'>, range: { from?: string | null; to?: string | null }, dataDays: string[]) {
  const anchor = dayNumber(period.startsOn);
  const weekOf = (date: string) => Math.floor((dayNumber(date) - anchor) / 7);
  const candidatesFirst = [weekOf(range.from ?? period.startsOn), ...dataDays.map(weekOf)];
  const candidatesLast = [weekOf(range.to ?? period.endsOn), ...dataDays.map(weekOf)];
  const first = Math.min(...candidatesFirst);
  const last = Math.max(...candidatesLast);
  const weeks: (WeekBucket & { index: number })[] = [];
  for (let index = first; index <= last; index++) {
    const start = anchor + index * 7;
    weeks.push({
      index,
      label: index >= 0 ? `Pekan ${index + 1}` : 'Sebelum periode',
      startsOn: dateOf(start),
      endsOn: dateOf(start + 6),
    });
  }
  return { weeks, weekOf };
}

/** Kelompokkan baris harian ke pekan periode; pekan tanpa data tetap ada (isi kosong). */
function groupByWeek<T extends { day: string }>(period: Period, query: ActivityStatsQuery, rows: T[]) {
  const { weeks, weekOf } = periodWeeks(period, query, rows.map(row => row.day));
  const grouped = new Map(weeks.map(week => [week.index, [] as T[]]));
  for (const row of rows) grouped.get(weekOf(row.day))!.push(row);
  return weeks.map(({ index, ...week }) => ({ week, rows: grouped.get(index)! }));
}

const sum = <T>(rows: T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0);

async function resolve(db: D1Database, user: CurrentUser, query: ActivityStatsQuery) {
  if (!can(user, 'dashboard:read') || !can(user, 'activities:read')) throw forbidden();
  const period = await findPeriod(db, query.periodCode);
  if (!period) throw notFound('Periode');
  const organId = scopedOrganIdFor(user, query.organId);
  return { period, filter: { periodId: period.id, organId, from: query.from, to: query.to } };
}

const periodSummary = (period: Period) => ({ code: period.code, name: period.name, startsOn: period.startsOn, endsOn: period.endsOn });

export async function getEventStats(db: D1Database, user: CurrentUser, query: ActivityStatsQuery) {
  const { period, filter } = await resolve(db, user, query);
  const rows = await loadEventStats(db, filter);
  return {
    period: periodSummary(period),
    summary: { ...rows.summary, documentationPercent: percentOf(rows.summary.withDocumentation, rows.summary.total) },
    weekly:
      rows.summary.total === 0
        ? []
        : groupByWeek(period, query, rows.byDay).map(({ week, rows: days }) => ({
            ...week,
            count: sum(days, day => day.count),
            participants: sum(days, day => day.participants),
          })),
    byOrgan: rows.byOrgan,
  };
}

export async function getPartnershipStats(db: D1Database, user: CurrentUser, query: ActivityStatsQuery) {
  const { period, filter } = await resolve(db, user, query);
  const rows = await loadPartnershipStats(db, filter);
  return {
    period: periodSummary(period),
    summary: {
      ...rows.summary,
      agreementPercent: percentOf(rows.summary.withAgreement, rows.summary.total),
      documentationPercent: percentOf(rows.summary.withDocumentation, rows.summary.total),
    },
    weekly:
      rows.summary.total === 0
        ? []
        : groupByWeek(period, query, rows.byDay).map(({ week, rows: days }) => ({ ...week, count: sum(days, day => day.count) })),
    byOrgan: rows.byOrgan,
  };
}

export type EventStats = Awaited<ReturnType<typeof getEventStats>>;
export type PartnershipStats = Awaited<ReturnType<typeof getPartnershipStats>>;

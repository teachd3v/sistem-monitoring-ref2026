export interface Period {
  id: string;
  code: string;
  name: string;
  startsOn: string;
  endsOn: string;
  targetAmount: number;
  timezone: string;
  isActive: boolean;
}

export interface PeriodTarget {
  label: string;
  startsOn: string;
  endsOn: string;
  cumulativeTarget: number;
}

interface PeriodRow {
  id: string;
  code: string;
  name: string;
  starts_on: string;
  ends_on: string;
  target_amount: number;
  timezone: string;
  is_active: number;
}

const PERIOD_COLUMNS = 'id, code, name, starts_on, ends_on, target_amount, timezone, is_active';

function toPeriod(row: PeriodRow): Period {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    targetAmount: row.target_amount,
    timezone: row.timezone,
    isActive: row.is_active === 1,
  };
}

export async function listPeriods(db: D1Database): Promise<Period[]> {
  const { results } = await db.prepare(`SELECT ${PERIOD_COLUMNS} FROM periods ORDER BY starts_on DESC`).all<PeriodRow>();
  return results.map(toPeriod);
}

/** Periode menurut kode, atau periode aktif kalau kode kosong. */
export async function findPeriod(db: D1Database, code?: string | null): Promise<Period | null> {
  const row = code
    ? await db.prepare(`SELECT ${PERIOD_COLUMNS} FROM periods WHERE code = ?`).bind(code).first<PeriodRow>()
    : await db.prepare(`SELECT ${PERIOD_COLUMNS} FROM periods WHERE is_active = 1`).first<PeriodRow>();
  return row ? toPeriod(row) : null;
}

export async function listPeriodTargets(db: D1Database, periodId: string): Promise<PeriodTarget[]> {
  const { results } = await db
    .prepare(
      'SELECT label, starts_on, ends_on, cumulative_target FROM period_targets WHERE period_id = ? ORDER BY starts_on',
    )
    .bind(periodId)
    .all<{ label: string; starts_on: string; ends_on: string; cumulative_target: number }>();
  return results.map(row => ({
    label: row.label,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    cumulativeTarget: row.cumulative_target,
  }));
}

export async function findPeriodById(db: D1Database, id: string): Promise<Period | null> {
  const row = await db.prepare(`SELECT ${PERIOD_COLUMNS} FROM periods WHERE id = ?`).bind(id).first<PeriodRow>();
  return row ? toPeriod(row) : null;
}

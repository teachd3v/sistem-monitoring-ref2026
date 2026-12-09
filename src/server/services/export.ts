import type { CurrentUser } from '../auth/permissions';
import { notFound } from '../errors';
import { listEvents, listPartnerships } from '../repositories/activities';
import { findPeriod } from '../repositories/periods';
import { listTransactions } from '../repositories/transactions';
import { can, forbidden, scopedOrganIdFor } from './access-scope';

// Batas aman untuk satu kali ekspor; satu periode kampanye jauh di bawah angka ini.
const EXPORT_LIMIT = 20000;

/** Semua data satu periode untuk diunduh sebagai Excel. */
export async function getExportData(db: D1Database, user: CurrentUser, periodCode?: string | null) {
  if (!can(user, 'transactions:read') || !can(user, 'activities:read')) throw forbidden();
  const period = await findPeriod(db, periodCode);
  if (!period) throw notFound('Periode');
  const organId = scopedOrganIdFor(user);
  const page = { limit: EXPORT_LIMIT, offset: 0 };

  const [transactions, events, partnerships] = await Promise.all([
    listTransactions(db, { periodId: period.id, programOrganId: organId }, page),
    listEvents(db, { periodId: period.id, organId }, page),
    listPartnerships(db, { periodId: period.id, organId }, page),
  ]);
  return {
    period: { code: period.code, name: period.name },
    transactions: transactions.items,
    events: events.items,
    partnerships: partnerships.items,
  };
}

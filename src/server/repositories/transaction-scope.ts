/** Filter yang dipakai bersama oleh dashboard dan daftar transaksi. */
export interface TransactionScope {
  periodId: string;
  /** Tanggal lokal 'YYYY-MM-DD', inklusif. */
  from?: string | null;
  /** Tanggal lokal 'YYYY-MM-DD', inklusif. */
  to?: string | null;
  campaignId?: string | null;
  programOrganId?: string | null;
}

export interface SqlFragment {
  sql: string;
  params: unknown[];
}

/** WHERE untuk tabel transactions dengan alias `t`. */
export function scopeWhere(scope: TransactionScope): SqlFragment {
  const clauses = ['t.period_id = ?'];
  const params: unknown[] = [scope.periodId];

  // transacted_at disimpan sebagai jam lokal 'YYYY-MM-DD HH:MM:SS', jadi
  // perbandingan string tetap memakai index.
  if (scope.from) {
    clauses.push('t.transacted_at >= ?');
    params.push(`${scope.from} 00:00:00`);
  }
  if (scope.to) {
    clauses.push('t.transacted_at <= ?');
    params.push(`${scope.to} 23:59:59`);
  }
  if (scope.campaignId) {
    clauses.push('t.campaign_id = ?');
    params.push(scope.campaignId);
  }
  if (scope.programOrganId) {
    clauses.push('t.program_organ_id = ?');
    params.push(scope.programOrganId);
  }
  return { sql: clauses.join(' AND '), params };
}

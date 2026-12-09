// Agregat event dan kemitraan untuk dashboard. Satu round trip ke D1 per jenis.
import { filterClauses, type ActivityFilter } from './activities';

export type ActivityStatsFilter = Omit<ActivityFilter, 'search'>;

export interface EventStatsRows {
  summary: { total: number; participants: number; withParticipantCount: number; organs: number; withDocumentation: number };
  byDay: { day: string; count: number; participants: number }[];
  byOrgan: { organId: string; organName: string; count: number; participants: number }[];
}

export interface PartnershipStatsRows {
  summary: { total: number; organs: number; withAgreement: number; withDocumentation: number };
  byDay: { day: string; count: number }[];
  byOrgan: { organId: string; organName: string; count: number }[];
}

export async function loadEventStats(db: D1Database, filter: ActivityStatsFilter): Promise<EventStatsRows> {
  const where = filterClauses(filter, 'e', 'held_on', 'name');
  const statement = (sql: string) => db.prepare(sql).bind(...where.params);
  const [summary, byDay, byOrgan] = await db.batch([
    statement(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(e.participant_count), 0) AS participants,
              COUNT(e.participant_count) AS withParticipantCount,
              COUNT(DISTINCT e.organ_id) AS organs,
              COALESCE(SUM(EXISTS (SELECT 1 FROM attachments a WHERE a.event_id = e.id)), 0) AS withDocumentation
       FROM events e WHERE ${where.sql}`,
    ),
    statement(
      `SELECT e.held_on AS day, COUNT(*) AS count, COALESCE(SUM(e.participant_count), 0) AS participants
       FROM events e WHERE ${where.sql} GROUP BY e.held_on ORDER BY e.held_on`,
    ),
    statement(
      `SELECT o.id AS organId, o.name AS organName, COUNT(*) AS count, COALESCE(SUM(e.participant_count), 0) AS participants
       FROM events e JOIN organs o ON o.id = e.organ_id
       WHERE ${where.sql} GROUP BY o.id ORDER BY count DESC, o.name`,
    ),
  ]);
  return {
    summary: summary.results[0] as EventStatsRows['summary'],
    byDay: byDay.results as EventStatsRows['byDay'],
    byOrgan: byOrgan.results as EventStatsRows['byOrgan'],
  };
}

export async function loadPartnershipStats(db: D1Database, filter: ActivityStatsFilter): Promise<PartnershipStatsRows> {
  const where = filterClauses(filter, 'p', 'agreed_on', 'partner_name');
  const statement = (sql: string) => db.prepare(sql).bind(...where.params);
  const hasAttachment = (kind: string) =>
    `COALESCE(SUM(EXISTS (SELECT 1 FROM attachments a WHERE a.partnership_id = p.id AND a.kind = '${kind}')), 0)`;
  const [summary, byDay, byOrgan] = await db.batch([
    statement(
      `SELECT COUNT(*) AS total,
              COUNT(DISTINCT p.organ_id) AS organs,
              ${hasAttachment('agreement')} AS withAgreement,
              ${hasAttachment('documentation')} AS withDocumentation
       FROM partnerships p WHERE ${where.sql}`,
    ),
    statement(
      `SELECT p.agreed_on AS day, COUNT(*) AS count
       FROM partnerships p WHERE ${where.sql} GROUP BY p.agreed_on ORDER BY p.agreed_on`,
    ),
    statement(
      `SELECT o.id AS organId, o.name AS organName, COUNT(*) AS count
       FROM partnerships p JOIN organs o ON o.id = p.organ_id
       WHERE ${where.sql} GROUP BY o.id ORDER BY count DESC, o.name`,
    ),
  ]);
  return {
    summary: summary.results[0] as PartnershipStatsRows['summary'],
    byDay: byDay.results as PartnershipStatsRows['byDay'],
    byOrgan: byOrgan.results as PartnershipStatsRows['byOrgan'],
  };
}

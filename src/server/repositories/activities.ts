// Event dan kemitraan beserta lampirannya di R2.
import { likePattern } from './like';

export interface AttachmentItem {
  id: string;
  kind: 'documentation' | 'agreement';
  key: string;
  contentType: string;
  sizeBytes: number;
  originalName: string | null;
}

export interface EventItem {
  id: string;
  name: string;
  location: string;
  heldOn: string;
  participants: string;
  participantCount: number | null;
  organ: { id: string; name: string };
  picName: string;
  attachments: AttachmentItem[];
}

export interface PartnershipItem {
  id: string;
  partnerName: string;
  agreedOn: string;
  organ: { id: string; name: string };
  picName: string;
  attachments: AttachmentItem[];
}

export interface ActivityFilter {
  periodId: string;
  organId?: string | null;
  /** Rentang tanggal inklusif 'YYYY-MM-DD' atas tanggal event/kesepakatan. */
  from?: string | null;
  to?: string | null;
  search?: string | null;
}

interface AttachmentRow {
  id: string;
  owner_id: string;
  kind: AttachmentItem['kind'];
  r2_key: string;
  content_type: string;
  size_bytes: number;
  original_name: string | null;
}

function groupAttachments(rows: AttachmentRow[]): Map<string, AttachmentItem[]> {
  const grouped = new Map<string, AttachmentItem[]>();
  for (const row of rows) {
    const list = grouped.get(row.owner_id) ?? [];
    list.push({
      id: row.id,
      kind: row.kind,
      key: row.r2_key,
      contentType: row.content_type,
      sizeBytes: row.size_bytes,
      originalName: row.original_name,
    });
    grouped.set(row.owner_id, list);
  }
  return grouped;
}

export function filterClauses(filter: ActivityFilter, alias: string, dateColumn: string, searchColumn: string) {
  const clauses = [`${alias}.period_id = ?`];
  const params: unknown[] = [filter.periodId];
  if (filter.organId) {
    clauses.push(`${alias}.organ_id = ?`);
    params.push(filter.organId);
  }
  if (filter.from) {
    clauses.push(`${alias}.${dateColumn} >= ?`);
    params.push(filter.from);
  }
  if (filter.to) {
    clauses.push(`${alias}.${dateColumn} <= ?`);
    params.push(filter.to);
  }
  if (filter.search) {
    clauses.push(`${alias}.${searchColumn} LIKE ? ESCAPE '\\'`);
    params.push(likePattern(filter.search));
  }
  return { sql: clauses.join(' AND '), params };
}

const ATTACHMENT_COLUMNS = 'a.id, a.kind, a.r2_key, a.content_type, a.size_bytes, a.original_name';

export async function listEvents(
  db: D1Database,
  filter: ActivityFilter,
  page: { limit: number; offset: number },
): Promise<{ items: EventItem[]; total: number }> {
  const where = filterClauses(filter, 'e', 'held_on', 'name');
  const [count, rows] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS total FROM events e WHERE ${where.sql}`).bind(...where.params),
    db
      .prepare(
        `SELECT e.id, e.name, e.location, e.held_on, e.participants, e.participant_count,
                e.organ_id, o.name AS organ_name, e.pic_name
         FROM events e JOIN organs o ON o.id = e.organ_id
         WHERE ${where.sql} ORDER BY e.held_on DESC, e.name LIMIT ? OFFSET ?`,
      )
      .bind(...where.params, page.limit, page.offset),
  ]);

  const events = rows.results as {
    id: string;
    name: string;
    location: string;
    held_on: string;
    participants: string;
    participant_count: number | null;
    organ_id: string;
    organ_name: string;
    pic_name: string;
  }[];
  const attachments = await attachmentsFor(db, 'event_id', events.map(event => event.id));

  return {
    total: (count.results[0] as { total: number }).total,
    items: events.map(event => ({
      id: event.id,
      name: event.name,
      location: event.location,
      heldOn: event.held_on,
      participants: event.participants,
      participantCount: event.participant_count,
      organ: { id: event.organ_id, name: event.organ_name },
      picName: event.pic_name,
      attachments: attachments.get(event.id) ?? [],
    })),
  };
}

export async function listPartnerships(
  db: D1Database,
  filter: ActivityFilter,
  page: { limit: number; offset: number },
): Promise<{ items: PartnershipItem[]; total: number }> {
  const where = filterClauses(filter, 'p', 'agreed_on', 'partner_name');
  const [count, rows] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS total FROM partnerships p WHERE ${where.sql}`).bind(...where.params),
    db
      .prepare(
        `SELECT p.id, p.partner_name, p.agreed_on, p.organ_id, o.name AS organ_name, p.pic_name
         FROM partnerships p JOIN organs o ON o.id = p.organ_id
         WHERE ${where.sql} ORDER BY p.agreed_on DESC, p.partner_name LIMIT ? OFFSET ?`,
      )
      .bind(...where.params, page.limit, page.offset),
  ]);

  const partnerships = rows.results as {
    id: string;
    partner_name: string;
    agreed_on: string;
    organ_id: string;
    organ_name: string;
    pic_name: string;
  }[];
  const attachments = await attachmentsFor(db, 'partnership_id', partnerships.map(item => item.id));

  return {
    total: (count.results[0] as { total: number }).total,
    items: partnerships.map(item => ({
      id: item.id,
      partnerName: item.partner_name,
      agreedOn: item.agreed_on,
      organ: { id: item.organ_id, name: item.organ_name },
      picName: item.pic_name,
      attachments: attachments.get(item.id) ?? [],
    })),
  };
}

async function attachmentsFor(
  db: D1Database,
  ownerColumn: 'event_id' | 'partnership_id',
  ownerIds: string[],
): Promise<Map<string, AttachmentItem[]>> {
  if (ownerIds.length === 0) return new Map();
  // D1 membatasi 100 parameter per statement.
  const chunks: string[][] = [];
  for (let i = 0; i < ownerIds.length; i += 90) chunks.push(ownerIds.slice(i, i + 90));
  const results = await db.batch(
    chunks.map(chunk =>
      db
        .prepare(
          `SELECT ${ATTACHMENT_COLUMNS}, a.${ownerColumn} AS owner_id
           FROM attachments a WHERE a.${ownerColumn} IN (${chunk.map(() => '?').join(', ')})
           ORDER BY a.kind, a.sort_order`,
        )
        .bind(...chunk),
    ),
  );
  return groupAttachments(results.flatMap(result => result.results as AttachmentRow[]));
}

export interface StoredFile {
  key: string;
  contentType: string;
  originalName: string | null;
  /** Organ pemilik event/kemitraan, untuk cek akses viewer. */
  organId: string;
}

export async function findStoredFile(db: D1Database, key: string): Promise<StoredFile | null> {
  return db
    .prepare(
      `SELECT a.r2_key AS key, a.content_type AS contentType, a.original_name AS originalName,
              COALESCE(e.organ_id, p.organ_id) AS organId
       FROM attachments a
       LEFT JOIN events e ON e.id = a.event_id
       LEFT JOIN partnerships p ON p.id = a.partnership_id
       WHERE a.r2_key = ?`,
    )
    .bind(key)
    .first<StoredFile>();
}

import { beforeEach, describe, expect, it } from 'vitest';
import { listEventsFor } from '../src/server/services/activities';
import { getEventStats, getPartnershipStats, periodWeeks } from '../src/server/services/activity-stats';
import { migratedDb, type TestD1 } from './support/d1';
import { ids, seedFixture, users } from './support/fixture';

let db: TestD1;

function seedActivities() {
  const event = db.sqlite.prepare(
    `INSERT INTO events (id, period_id, name, location, held_on, participants, participant_count, organ_id, pic_name)
     VALUES (?, ?, ?, 'Bogor', ?, ?, ?, ?, 'Rina')`,
  );
  event.run('ev-1', ids.period, 'Buka bersama', '2026-02-02', '120 santri', 120, ids.organA);
  event.run('ev-2', ids.period, 'Kajian', '2026-02-03', 'warga sekitar', null, ids.organA);
  event.run('ev-3', ids.period, 'Santunan', '2026-02-10', '30 anak', 30, ids.organB);
  event.run('ev-4', ids.period, 'Pesantren kilat', '2026-03-01', '50 siswa', 50, ids.organA);
  event.run('ev-old', ids.oldPeriod, 'Event lama', '2025-03-05', '10 orang', 10, ids.organA);

  const partnership = db.sqlite.prepare(
    `INSERT INTO partnerships (id, period_id, partner_name, agreed_on, organ_id, pic_name) VALUES (?, ?, ?, ?, ?, 'Rina')`,
  );
  partnership.run('pk-1', ids.period, 'PT Contoh', '2026-02-04', ids.organA);
  partnership.run('pk-2', ids.period, 'Yayasan Contoh', '2026-02-12', ids.organB);
  partnership.run('pk-3', ids.period, 'CV Contoh', '2026-02-13', ids.organB);

  const attachment = db.sqlite.prepare(
    `INSERT INTO attachments (id, event_id, partnership_id, kind, r2_key, content_type, size_bytes) VALUES (?, ?, ?, ?, ?, 'image/jpeg', 10)`,
  );
  attachment.run('at-1', 'ev-1', null, 'documentation', 'k/1.jpg');
  attachment.run('at-2', 'ev-1', null, 'documentation', 'k/2.jpg');
  attachment.run('at-3', 'ev-3', null, 'documentation', 'k/3.jpg');
  attachment.run('at-4', null, 'pk-1', 'agreement', 'k/4.pdf');
  attachment.run('at-5', null, 'pk-1', 'documentation', 'k/5.jpg');
  attachment.run('at-6', null, 'pk-2', 'documentation', 'k/6.jpg');
}

beforeEach(() => {
  db = migratedDb();
  seedFixture(db);
  seedActivities();
});

describe('getEventStats', () => {
  it('menghitung ringkasan, pekan periode, dan per organ', async () => {
    const stats = await getEventStats(db.asD1(), users.admin, {});

    expect(stats.summary).toEqual({
      total: 4,
      participants: 200,
      withParticipantCount: 3,
      organs: 2,
      withDocumentation: 2,
      documentationPercent: 50,
    });
    // Periode 1 Feb – 31 Mar = 9 pekan; pekan tanpa event tetap muncul.
    expect(stats.weekly).toHaveLength(9);
    expect(stats.weekly[0]).toEqual({ label: 'Pekan 1', startsOn: '2026-02-01', endsOn: '2026-02-07', count: 2, participants: 120 });
    expect(stats.weekly[1]).toMatchObject({ label: 'Pekan 2', count: 1, participants: 30 });
    expect(stats.weekly[2]).toMatchObject({ count: 0, participants: 0 });
    expect(stats.weekly[4]).toMatchObject({ label: 'Pekan 5', count: 1 });
    expect(stats.byOrgan).toEqual([
      { organId: ids.organA, organName: 'Organ A', count: 3, participants: 170 },
      { organId: ids.organB, organName: 'Organ B', count: 1, participants: 30 },
    ]);
  });

  it('memakai filter tanggal untuk ringkasan dan rentang pekan', async () => {
    const stats = await getEventStats(db.asD1(), users.admin, { from: '2026-02-08', to: '2026-02-14' });
    expect(stats.summary.total).toBe(1);
    expect(stats.weekly.map(week => [week.label, week.count])).toEqual([['Pekan 2', 1]]);
  });

  it('mengunci viewer ke organnya dan menolak organ lain', async () => {
    const stats = await getEventStats(db.asD1(), users.viewerA, {});
    expect(stats.summary.total).toBe(3);
    expect(stats.byOrgan.map(row => row.organId)).toEqual([ids.organA]);
    await expect(getEventStats(db.asD1(), users.viewerA, { organId: ids.organB })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('mengembalikan nol tanpa pekan saat tidak ada event', async () => {
    const stats = await getEventStats(db.asD1(), users.admin, { periodCode: 'REF2025', organId: ids.organB });
    expect(stats.summary).toMatchObject({ total: 0, participants: 0, documentationPercent: 0 });
    expect(stats.weekly).toEqual([]);
    expect(stats.byOrgan).toEqual([]);
  });

  it('menolak periode yang tidak ada', async () => {
    await expect(getEventStats(db.asD1(), users.admin, { periodCode: 'TIDAK-ADA' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('getPartnershipStats', () => {
  it('menghitung dokumen PKS, dokumentasi, dan per organ', async () => {
    const stats = await getPartnershipStats(db.asD1(), users.admin, {});
    expect(stats.summary).toEqual({
      total: 3,
      organs: 2,
      withAgreement: 1,
      withDocumentation: 2,
      agreementPercent: 33.3,
      documentationPercent: 66.7,
    });
    expect(stats.weekly.slice(0, 2).map(week => week.count)).toEqual([1, 2]);
    expect(stats.byOrgan).toEqual([
      { organId: ids.organB, organName: 'Organ B', count: 2 },
      { organId: ids.organA, organName: 'Organ A', count: 1 },
    ]);
  });

  it('memfilter organ untuk admin', async () => {
    const stats = await getPartnershipStats(db.asD1(), users.admin, { organId: ids.organA });
    expect(stats.summary).toMatchObject({ total: 1, withAgreement: 1, agreementPercent: 100 });
  });
});

describe('periodWeeks', () => {
  it('menambah pekan "Sebelum periode" untuk data yang mendahului periode', () => {
    const { weeks } = periodWeeks({ startsOn: '2026-02-01', endsOn: '2026-02-14' }, {}, ['2026-01-30']);
    expect(weeks.map(week => [week.label, week.startsOn])).toEqual([
      ['Sebelum periode', '2026-01-25'],
      ['Pekan 1', '2026-02-01'],
      ['Pekan 2', '2026-02-08'],
    ]);
  });
});

describe('daftar event dengan filter tanggal', () => {
  it('hanya mengembalikan event dalam rentang tanggal', async () => {
    const page = { page: 1, pageSize: 10, limit: 10, offset: 0 };
    const result = await listEventsFor(db.asD1(), users.admin, { from: '2026-02-03', to: '2026-02-10' }, page);
    expect(result.items.map(item => item.id)).toEqual(['ev-3', 'ev-2']);
  });
});

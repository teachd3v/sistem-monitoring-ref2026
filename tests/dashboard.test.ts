import { beforeEach, describe, expect, it } from 'vitest';
import { eachDay, getDashboard, percentOf } from '../src/server/services/dashboard';
import { migratedDb, type TestD1 } from './support/d1';
import { ids, seedFixture, users } from './support/fixture';

let db: TestD1;

beforeEach(() => {
  db = migratedDb();
  seedFixture(db);
});

describe('getDashboard', () => {
  it('menghitung ringkasan hanya dari transaksi tervalidasi di periode aktif', async () => {
    const dashboard = await getDashboard(db.asD1(), users.admin, {});

    expect(dashboard.period.code).toBe('REF2026');
    expect(dashboard.summary).toEqual({
      validatedAmount: 170000,
      cashAmount: 150000,
      goodsAmount: 20000,
      donorCount: 1,
      transactionCount: 3,
      targetAmount: 1000000,
      progressPercent: 17,
    });
    expect(dashboard.status).toMatchObject({ total: 6, pending: 1, review: 1, validated: 3, rejected: 1 });
  });

  it('menghitung capaian kumulatif per pekan sampai akhir hari terakhir pekan', async () => {
    const { weekly } = await getDashboard(db.asD1(), users.admin, {});
    expect(weekly.map(week => [week.label, week.cumulativeAmount, week.targetPercent])).toEqual([
      ['Pekan 1', 70000, 10],
      ['Pekan 2', 170000, 30],
    ]);
  });

  it('mengisi hari tanpa donasi dengan nol', async () => {
    const { daily } = await getDashboard(db.asD1(), users.admin, {});
    expect(daily).toHaveLength(8);
    expect(daily[0]).toEqual({ date: '2026-02-02', amount: 70000, count: 2 });
    expect(daily[1]).toEqual({ date: '2026-02-03', amount: 0, count: 0 });
  });

  it('memakai nama "Hamba Allah" untuk donatur tanpa nama', async () => {
    const { topDonors } = await getDashboard(db.asD1(), users.admin, {});
    expect(topDonors).toEqual([
      { name: 'Hamba Allah', count: 1, amount: 100000 },
      { name: 'Andi', count: 2, amount: 70000 },
    ]);
  });

  it('menyaring rentang tanggal secara inklusif', async () => {
    const dashboard = await getDashboard(db.asD1(), users.admin, { from: '2026-02-02', to: '2026-02-02' });
    expect(dashboard.summary.validatedAmount).toBe(70000);
  });

  it('bisa membuka periode lain lewat kodenya', async () => {
    const dashboard = await getDashboard(db.asD1(), users.admin, { periodCode: 'REF2025' });
    expect(dashboard.summary.validatedAmount).toBe(999);
  });

  it('mengunci viewer ke organnya sendiri', async () => {
    const dashboard = await getDashboard(db.asD1(), users.viewerA, {});
    expect(dashboard.filters.organId).toBe(ids.organA);
    expect(dashboard.summary.validatedAmount).toBe(70000);
    expect(dashboard.byProgramOrgan.map(row => row.organId)).toEqual([ids.organA]);
  });

  it('menolak viewer yang meminta data organ lain', async () => {
    await expect(getDashboard(db.asD1(), users.viewerA, { organId: ids.organB })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('melapor periode yang tidak ada', async () => {
    await expect(getDashboard(db.asD1(), users.admin, { periodCode: 'NOPE' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('helper', () => {
  it('eachDay inklusif dan aman lintas bulan', () => {
    expect(eachDay('2026-02-27', '2026-03-02')).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']);
  });

  it('percentOf satu desimal dan aman untuk pembagi nol', () => {
    expect(percentOf(1, 3)).toBe(33.3);
    expect(percentOf(5, 0)).toBe(0);
  });
});

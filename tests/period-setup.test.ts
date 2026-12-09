import { beforeEach, describe, expect, it } from 'vitest';
import { findPeriod } from '../src/server/repositories/periods';
import {
  activatePeriodFor,
  copyCampaignsFrom,
  createCampaign,
  getPeriodSetup,
  saveTargets,
  updateCampaign,
} from '../src/server/services/period-setup';
import { createPeriod } from '../src/server/services/periods';
import { migratedDb, type TestD1 } from './support/d1';
import { ids, seedFixture, users } from './support/fixture';

let db: TestD1;
let counter = 0;
const clock = { now: () => '2026-12-09T00:00:00.000Z', newId: () => `id-${++counter}` };
let next: string;

const campaign = (overrides: Record<string, unknown> = {}) => ({
  name: 'Sedekah Ramadan',
  organId: ids.organA,
  defaultDonationType: 'infak_umum',
  uniqueCode: '',
  ...overrides,
});

beforeEach(async () => {
  db = migratedDb();
  seedFixture(db);
  const period = await createPeriod(
    db.asD1(),
    users.admin,
    { code: 'REF2027', name: 'Kampanye 2027', startsOn: '2027-02-01', endsOn: '2027-03-31', targetAmount: 2_000_000 },
    clock,
  );
  next = period.id;
});

describe('campaign per periode', () => {
  it('menambah dan mengubah campaign, lalu mencatatnya di audit log', async () => {
    const created = await createCampaign(db.asD1(), users.admin, next, campaign({ uniqueCode: '07' }), clock);
    expect(created).toMatchObject({ periodId: next, name: 'Sedekah Ramadan', uniqueCode: '07', isActive: true, transactionCount: 0 });
    const updated = await updateCampaign(db.asD1(), users.admin, created.id, campaign({ name: 'Sedekah Ramadan 2027', uniqueCode: '', isActive: false }), clock);
    expect(updated).toMatchObject({ name: 'Sedekah Ramadan 2027', uniqueCode: null, isActive: false });
    const actions = db.sqlite.prepare("SELECT action FROM audit_log WHERE entity_type = 'campaign' ORDER BY action").all();
    expect(actions).toEqual([{ action: 'campaign.create' }, { action: 'campaign.update' }]);
  });

  it('menolak nama atau kode unik yang sudah dipakai di periode yang sama', async () => {
    await expect(createCampaign(db.asD1(), users.admin, ids.period, campaign({ name: 'campaign a' }), clock)).rejects.toMatchObject({
      details: { name: expect.stringContaining('sudah dipakai') },
    });
    await expect(createCampaign(db.asD1(), users.admin, ids.period, campaign({ uniqueCode: '22' }), clock)).rejects.toMatchObject({
      details: { uniqueCode: 'Kode 22 sudah dipakai "Campaign B".' },
    });
    // Kode yang sama boleh dipakai di periode lain.
    await expect(createCampaign(db.asD1(), users.admin, next, campaign({ uniqueCode: '22' }), clock)).resolves.toMatchObject({ uniqueCode: '22' });
  });

  it('menolak organ, jenis donasi, dan kode unik yang tidak valid, serta pengguna bukan admin', async () => {
    await expect(
      createCampaign(db.asD1(), users.admin, next, campaign({ organId: 'tidak-ada', defaultDonationType: 'lain', uniqueCode: '7a' }), clock),
    ).rejects.toMatchObject({ details: { organId: expect.any(String), defaultDonationType: expect.any(String), uniqueCode: expect.any(String) } });
    await expect(createCampaign(db.asD1(), users.validator, next, campaign(), clock)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('menyalin campaign aktif dari periode lain tanpa menggandakan nama atau kode unik', async () => {
    await createCampaign(db.asD1(), users.admin, next, campaign({ name: 'Campaign B', uniqueCode: '11' }), clock);
    const result = await copyCampaignsFrom(db.asD1(), users.admin, next, { fromPeriodId: ids.period }, clock);
    expect(result).toEqual({ copied: 1, skipped: 1, codesCleared: 1 });
    const setup = await getPeriodSetup(db.asD1(), users.admin, next);
    expect(setup.campaigns.map(item => [item.name, item.uniqueCode])).toEqual([
      ['Campaign A', null],
      ['Campaign B', '11'],
    ]);
  });
});

describe('target mingguan', () => {
  const week = (label: string, startsOn: string, endsOn: string, cumulativeTarget: number | string) => ({ label, startsOn, endsOn, cumulativeTarget });

  it('mengganti seluruh target sekaligus', async () => {
    await saveTargets(db.asD1(), users.admin, next, { targets: [week('Pekan 1', '2027-02-01', '2027-02-07', 100)] }, clock);
    const saved = await saveTargets(
      db.asD1(),
      users.admin,
      next,
      { targets: [week('Pekan 1', '2027-02-01', '2027-02-07', '500'), week('Pekan 2', '2027-02-08', '2027-02-14', 1_000)] },
      clock,
    );
    expect(saved.map(item => [item.label, item.cumulativeTarget])).toEqual([
      ['Pekan 1', 500],
      ['Pekan 2', 1000],
    ]);
  });

  it('menunjuk baris yang tumpang tindih, di luar periode, atau targetnya turun', async () => {
    await expect(
      saveTargets(
        db.asD1(),
        users.admin,
        next,
        {
          targets: [
            week('Pekan 1', '2027-02-01', '2027-02-07', 500),
            week('Pekan 2', '2027-02-05', '2027-02-14', 400),
            week('Pekan 3', '2027-04-01', '2027-04-07', 900),
          ],
        },
        clock,
      ),
    ).rejects.toMatchObject({
      details: {
        'targets.1.startsOn': 'Tumpang tindih dengan baris sebelumnya.',
        'targets.1.cumulativeTarget': 'Target kumulatif tidak boleh turun.',
        'targets.2.startsOn': 'Di luar tanggal periode.',
      },
    });
  });
});

describe('aktifkan periode', () => {
  it('menolak periode tanpa campaign aktif', async () => {
    await expect(activatePeriodFor(db.asD1(), users.admin, next, clock)).rejects.toMatchObject({ code: 'conflict' });
    expect((await findPeriod(db.asD1()))?.code).toBe('REF2026');
  });

  it('memindahkan periode aktif dan menonaktifkan yang lama', async () => {
    await createCampaign(db.asD1(), users.admin, next, campaign(), clock);
    const period = await activatePeriodFor(db.asD1(), users.admin, next, clock);
    expect(period.isActive).toBe(true);
    expect((await findPeriod(db.asD1()))?.code).toBe('REF2027');
    const active = db.sqlite.prepare('SELECT code FROM periods WHERE is_active = 1').all();
    expect(active).toEqual([{ code: 'REF2027' }]);
  });

  it('hanya admin yang boleh mengaktifkan periode', async () => {
    await expect(activatePeriodFor(db.asD1(), users.finance, ids.oldPeriod, clock)).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('isi otomatis target mingguan', () => {
  it('membagi periode per 7 hari dan menutup pekan terakhir tepat di target periode', async () => {
    const { weeklyTargets } = await import('../src/components/TargetEditor');
    const rows = weeklyTargets({ startsOn: '2027-02-01', endsOn: '2027-02-17', targetAmount: 1_700_000 });
    expect(rows).toEqual([
      { label: 'Pekan 1', startsOn: '2027-02-01', endsOn: '2027-02-07', cumulativeTarget: '700000' },
      { label: 'Pekan 2', startsOn: '2027-02-08', endsOn: '2027-02-14', cumulativeTarget: '1400000' },
      { label: 'Pekan 3', startsOn: '2027-02-15', endsOn: '2027-02-17', cumulativeTarget: '1700000' },
    ]);
  });
});

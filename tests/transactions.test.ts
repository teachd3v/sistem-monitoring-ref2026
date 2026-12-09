import { beforeEach, describe, expect, it } from 'vitest';
import {
  editTransaction,
  listTransactionsFor,
  markTransactionForReview,
  rejectTransaction,
  reopenTransaction,
  validateTransaction,
  type Clock,
} from '../src/server/services/transactions';
import { migratedDb, type TestD1 } from './support/d1';
import { ids, INITIAL_UPDATED_AT, seedFixture, users } from './support/fixture';

let db: TestD1;
let counter = 0;
const clock: Clock = { now: () => '2026-02-20T01:02:03.000Z', newId: () => `audit-${++counter}` };
const page = (pageNumber = 1, pageSize = 25) => ({ page: pageNumber, pageSize, limit: pageSize, offset: (pageNumber - 1) * pageSize });

const validBody = {
  updatedAt: INITIAL_UPDATED_AT,
  campaignId: ids.campaignB,
  donorType: 'corporate',
  category: 'uang',
  method: 'tunai',
};

function auditRows() {
  return db.sqlite.prepare('SELECT user_id, action, entity_id, details FROM audit_log ORDER BY created_at').all();
}

beforeEach(() => {
  db = migratedDb();
  seedFixture(db);
});

describe('listTransactionsFor', () => {
  it('membagi hasil per halaman dengan total yang benar', async () => {
    const first = await listTransactionsFor(db.asD1(), users.admin, {}, page(1, 4));
    const second = await listTransactionsFor(db.asD1(), users.admin, {}, page(2, 4));
    expect(first).toMatchObject({ total: 6, totalPages: 2 });
    expect(first.items).toHaveLength(4);
    expect(second.items).toHaveLength(2);
    expect(first.items[0].transactedAt >= first.items[3].transactedAt).toBe(true);
  });

  it('memfilter status', async () => {
    const result = await listTransactionsFor(db.asD1(), users.admin, { status: 'pending' }, page());
    expect(result.items.map(item => item.id)).toEqual(['tx-pending']);
  });

  it('mencari karakter % dan _ apa adanya, bukan sebagai wildcard', async () => {
    const percent = await listTransactionsFor(db.asD1(), users.admin, { search: '100%' }, page());
    const underscore = await listTransactionsFor(db.asD1(), users.admin, { search: 'i_x' }, page());
    const noMatch = await listTransactionsFor(db.asD1(), users.admin, { search: '%' }, page());
    expect(percent.items.map(item => item.id)).toEqual(['tx-pending']);
    expect(underscore.items.map(item => item.id)).toEqual(['tx-review']);
    expect(noMatch.items.map(item => item.id)).toEqual(['tx-pending']);
  });

  it('viewer hanya melihat transaksi organnya', async () => {
    const result = await listTransactionsFor(db.asD1(), users.viewerA, {}, page());
    expect(result.items.every(item => item.programOrgan?.id === ids.organA)).toBe(true);
    expect(result.total).toBe(5);
  });
});

describe('validateTransaction', () => {
  it('menandai tervalidasi, mencatat validator, dan menulis audit log', async () => {
    const result = await validateTransaction(db.asD1(), users.validator, 'tx-pending', validBody, clock);

    expect(result).toMatchObject({
      status: 'validated',
      campaign: { id: ids.campaignB },
      // Organ pelaksana & jenis donasi mengikuti campaign kalau tidak diisi.
      programOrgan: { id: ids.organB },
      donationTypeCode: 'zakat_umum',
      donorType: 'corporate',
      validatedBy: 'Validator',
      validatedAt: clock.now(),
      updatedAt: clock.now(),
    });
    expect(auditRows()).toEqual([
      expect.objectContaining({ user_id: users.validator.id, action: 'transaction.validate', entity_id: 'tx-pending' }),
    ]);
  });

  it('membersihkan catatan review saat divalidasi', async () => {
    const result = await validateTransaction(db.asD1(), users.validator, 'tx-review', validBody, clock);
    expect(result.reviewNote).toBeNull();
  });

  it('menolak versi data yang sudah basi tanpa menulis audit log', async () => {
    await expect(
      validateTransaction(db.asD1(), users.validator, 'tx-pending', { ...validBody, updatedAt: '2000-01-01T00:00:00.000Z' }, clock),
    ).rejects.toMatchObject({ code: 'conflict' });
    expect(auditRows()).toEqual([]);
  });

  it('menolak validasi ganda oleh dua validator', async () => {
    await validateTransaction(db.asD1(), users.validator, 'tx-pending', validBody, clock);
    await expect(validateTransaction(db.asD1(), users.admin, 'tx-pending', validBody, clock)).rejects.toMatchObject({
      code: 'conflict',
    });
    expect(auditRows()).toHaveLength(1);
  });

  it('menolak campaign dari periode lain', async () => {
    await expect(
      validateTransaction(db.asD1(), users.validator, 'tx-pending', { ...validBody, campaignId: ids.oldCampaign }, clock),
    ).rejects.toMatchObject({ code: 'invalid_input', details: { campaignId: expect.any(String) } });
  });

  it('menolak pilihan yang tidak dikenal', async () => {
    await expect(
      validateTransaction(db.asD1(), users.validator, 'tx-pending', { ...validBody, method: 'cek' }, clock),
    ).rejects.toMatchObject({ code: 'invalid_input', details: { method: expect.any(String) } });
  });

  it('melarang viewer dan finance memvalidasi', async () => {
    for (const user of [users.viewerA, users.finance]) {
      await expect(validateTransaction(db.asD1(), user, 'tx-pending', validBody, clock)).rejects.toMatchObject({
        code: 'forbidden',
      });
    }
  });

  it('melapor transaksi yang tidak ada', async () => {
    await expect(validateTransaction(db.asD1(), users.validator, 'nope', validBody, clock)).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('review, tolak, dan buka ulang', () => {
  it('review wajib punya catatan', async () => {
    await expect(
      markTransactionForReview(db.asD1(), users.validator, 'tx-pending', { updatedAt: INITIAL_UPDATED_AT, note: '  ' }, clock),
    ).rejects.toMatchObject({ code: 'invalid_input', details: { note: 'Wajib diisi.' } });

    const result = await markTransactionForReview(
      db.asD1(),
      users.validator,
      'tx-pending',
      { updatedAt: INITIAL_UPDATED_AT, note: 'Nominal beda dengan bukti' },
      clock,
    );
    expect(result).toMatchObject({ status: 'review', reviewNote: 'Nominal beda dengan bukti' });
  });

  it('menolak transaksi dengan alasan opsional', async () => {
    const result = await rejectTransaction(db.asD1(), users.validator, 'tx-pending', { updatedAt: INITIAL_UPDATED_AT }, clock);
    expect(result).toMatchObject({ status: 'rejected', reviewNote: null });
  });

  it('transaksi tervalidasi tidak bisa ditolak langsung', async () => {
    await expect(
      rejectTransaction(db.asD1(), users.validator, 'tx-1', { updatedAt: INITIAL_UPDATED_AT }, clock),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('hanya admin yang bisa membuka ulang, dan data validasinya dikosongkan', async () => {
    const body = { updatedAt: INITIAL_UPDATED_AT, reason: 'Salah campaign' };
    await expect(reopenTransaction(db.asD1(), users.validator, 'tx-1', body, clock)).rejects.toMatchObject({
      code: 'forbidden',
    });

    const result = await reopenTransaction(db.asD1(), users.admin, 'tx-1', body, clock);
    expect(result).toMatchObject({ status: 'pending', validatedBy: null, validatedAt: null });
    expect(auditRows()).toEqual([expect.objectContaining({ action: 'transaction.reopen', user_id: users.admin.id })]);
  });
});

describe('membatalkan penolakan', () => {
  it('validator boleh mengembalikan transaksi ditolak ke pending tanpa alasan', async () => {
    const result = await reopenTransaction(db.asD1(), users.validator, 'tx-rejected', { updatedAt: INITIAL_UPDATED_AT }, clock);
    expect(result).toMatchObject({ status: 'pending', reviewNote: null });
  });

  it('transaksi yang belum final tidak perlu dibuka ulang', async () => {
    await expect(
      reopenTransaction(db.asD1(), users.admin, 'tx-pending', { updatedAt: INITIAL_UPDATED_AT, reason: 'x' }, clock),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('membuka ulang transaksi tervalidasi wajib beralasan', async () => {
    await expect(reopenTransaction(db.asD1(), users.admin, 'tx-1', { updatedAt: INITIAL_UPDATED_AT }, clock)).rejects.toMatchObject({
      code: 'invalid_input',
      details: { reason: 'Wajib diisi.' },
    });
  });
});

describe('editTransaction', () => {
  const edit = { updatedAt: INITIAL_UPDATED_AT, transactedAt: '2026-02-10T09:30', donorName: 'Budi S', description: 'Transfer', amount: 7500 };

  it('mengoreksi data mutasi dan mencatat perubahan di audit log', async () => {
    const result = await editTransaction(db.asD1(), users.validator, 'tx-pending', edit, clock);
    expect(result).toMatchObject({ transactedAt: '2026-02-10 09:30:00', donorName: 'Budi S', amount: 7500, status: 'pending' });
    const [row] = auditRows() as { action: string; details: string }[];
    expect(row.action).toBe('transaction.edit');
    expect(JSON.parse(row.details)).toMatchObject({ amount: { from: 7000, to: 7500 }, donorName: { from: 'Budi 100%', to: 'Budi S' } });
  });

  it('menolak transaksi final, tanggal di luar periode, dan nominal tidak valid', async () => {
    await expect(editTransaction(db.asD1(), users.validator, 'tx-1', edit, clock)).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      editTransaction(db.asD1(), users.validator, 'tx-pending', { ...edit, transactedAt: '2025-12-31T10:00' }, clock),
    ).rejects.toMatchObject({ details: { transactedAt: expect.any(String) } });
    await expect(
      editTransaction(db.asD1(), users.validator, 'tx-pending', { ...edit, amount: 10.5 }, clock),
    ).rejects.toMatchObject({ details: { amount: expect.any(String) } });
  });

  it('finance dan viewer tidak bisa mengedit', async () => {
    for (const user of [users.finance, users.viewerA]) {
      await expect(editTransaction(db.asD1(), user, 'tx-pending', edit, clock)).rejects.toMatchObject({ code: 'forbidden' });
    }
  });
});

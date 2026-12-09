import { beforeEach, describe, expect, it } from 'vitest';
import { AppError } from '../src/server/errors';
import { findActiveUserByEmail } from '../src/server/repositories/users';
import type { Clock } from '../src/server/services/transactions';
import { createUser, listUsersFor, updateUserFor } from '../src/server/services/users';
import { migratedDb, type TestD1 } from './support/d1';
import { ids, seedFixture, users } from './support/fixture';

let db: TestD1;
let counter = 0;
const clock: Clock = { now: () => '2026-02-20T01:02:03.000Z', newId: () => `id-${++counter}` };

async function failure(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => null,
    caught => caught,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

function auditRows() {
  return db.sqlite.prepare("SELECT user_id, action, entity_id, details FROM audit_log WHERE entity_type = 'user'").all() as {
    user_id: string;
    action: string;
    entity_id: string;
    details: string;
  }[];
}

async function current(id: string) {
  const list = await listUsersFor(db.asD1(), users.admin);
  const found = list.find(item => item.id === id);
  if (!found) throw new Error(`pengguna ${id} tidak ada`);
  return found;
}

beforeEach(() => {
  counter = 0;
  db = migratedDb();
  seedFixture(db);
  db.sqlite.exec(`INSERT INTO users (id, email, display_name, role) VALUES ('u-legacy', NULL, 'Validator Lama', 'validator')`);
});

describe('listUsersFor', () => {
  it('hanya untuk admin', async () => {
    for (const actor of [users.validator, users.finance, users.viewerA]) {
      expect((await failure(listUsersFor(db.asD1(), actor))).code).toBe('forbidden');
    }
  });

  it('menampilkan semua pengguna, yang aktif lebih dulu, lengkap dengan organ', async () => {
    const list = await listUsersFor(db.asD1(), users.admin);
    expect(list).toHaveLength(6);
    expect(list.at(-1)).toMatchObject({ id: 'u-inactive', isActive: false });
    expect(list.find(item => item.id === 'u-finance')?.organ).toEqual({ id: ids.organA, name: 'Organ A' });
    expect(list.find(item => item.id === 'u-legacy')?.email).toBeNull();
  });
});

describe('createUser', () => {
  it('menambah pengguna dengan email kecil, bisa langsung login, dan tercatat di audit', async () => {
    const created = await createUser(
      db.asD1(),
      users.admin,
      { displayName: ' Sari ', email: ' Sari@Example.TEST ', role: 'finance', organId: ids.organB },
      clock,
    );
    expect(created).toMatchObject({ email: 'sari@example.test', displayName: 'Sari', role: 'finance', organ: { id: ids.organB }, isActive: true });
    expect(await findActiveUserByEmail(db.asD1(), 'sari@example.test')).toMatchObject({ role: 'finance', organId: ids.organB });
    expect(auditRows()).toEqual([
      expect.objectContaining({ user_id: users.admin.id, action: 'user.create', entity_id: created.id }),
    ]);
  });

  it('mengosongkan organ untuk admin dan validator', async () => {
    const created = await createUser(db.asD1(), users.admin, { displayName: 'Vina', email: 'vina@example.test', role: 'validator', organId: ids.organA }, clock);
    expect(created.organ).toBeNull();
  });

  it('mewajibkan organ untuk viewer, tapi tidak untuk finance', async () => {
    const error = await failure(createUser(db.asD1(), users.admin, { displayName: 'Vio', email: 'vio@example.test', role: 'viewer' }, clock));
    expect(error.details).toHaveProperty('organId');
    const finance = await createUser(db.asD1(), users.admin, { displayName: 'Fin', email: 'fin@example.test', role: 'finance' }, clock);
    expect(finance.organ).toBeNull();
  });

  it('menolak isian yang salah tanpa menyimpan apa pun', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ email: 'a@example.test', role: 'finance' }, 'displayName'],
      [{ displayName: 'A', email: 'bukan-email', role: 'finance' }, 'email'],
      [{ displayName: 'A', email: 'a@example.test', role: 'superadmin' }, 'role'],
      [{ displayName: 'A', email: 'a@example.test', role: 'viewer', organId: 'tidak-ada' }, 'organId'],
    ];
    for (const [body, field] of cases) {
      const error = await failure(createUser(db.asD1(), users.admin, body, clock));
      expect(error.code).toBe('invalid_input');
      expect(error.details).toHaveProperty(field);
    }
    expect(await listUsersFor(db.asD1(), users.admin)).toHaveLength(6);
    expect(auditRows()).toEqual([]);
  });

  it('menolak email yang sudah dipakai, tanpa membedakan huruf besar', async () => {
    const error = await failure(createUser(db.asD1(), users.admin, { displayName: 'Dobel', email: 'FINANCE@example.test', role: 'validator' }, clock));
    expect(error).toMatchObject({ code: 'conflict', details: { email: 'Email sudah terdaftar.' } });
  });

  it('hanya admin yang boleh menambah', async () => {
    const error = await failure(createUser(db.asD1(), users.validator, { displayName: 'X', email: 'x@example.test', role: 'admin' }, clock));
    expect(error.code).toBe('forbidden');
  });
});

describe('updateUserFor', () => {
  it('mengubah peran dan organ, mencatat hanya field yang berubah', async () => {
    const before = await current('u-finance');
    const updated = await updateUserFor(
      db.asD1(),
      users.admin,
      'u-finance',
      { version: before.version, displayName: 'Finance', email: 'finance@example.test', role: 'viewer', organId: ids.organB, isActive: true },
      clock,
    );
    expect(updated).toMatchObject({ role: 'viewer', organ: { id: ids.organB } });
    expect(updated.version).not.toBe(before.version);
    const [row] = auditRows();
    expect(row).toMatchObject({ action: 'user.update', entity_id: 'u-finance' });
    expect(JSON.parse(row.details)).toEqual({
      before: { role: 'finance', organId: ids.organA },
      after: { role: 'viewer', organId: ids.organB },
    });
  });

  it('menonaktifkan pengguna sehingga tidak bisa login lagi', async () => {
    const before = await current('u-validator');
    await updateUserFor(
      db.asD1(),
      users.admin,
      'u-validator',
      { version: before.version, displayName: 'Validator', email: 'validator@example.test', role: 'validator', isActive: false },
      clock,
    );
    expect(await findActiveUserByEmail(db.asD1(), 'validator@example.test')).toBeNull();
  });

  it('mengaktifkan kembali pengguna nonaktif', async () => {
    const before = await current('u-inactive');
    await updateUserFor(
      db.asD1(),
      users.admin,
      'u-inactive',
      { version: before.version, displayName: 'Nonaktif', email: 'nonaktif@example.test', role: 'validator', isActive: true },
      clock,
    );
    expect(await findActiveUserByEmail(db.asD1(), 'nonaktif@example.test')).not.toBeNull();
  });

  it('memasangkan email ke akun hasil migrasi, dan boleh tetap kosong', async () => {
    const legacy = await current('u-legacy');
    const unchanged = await updateUserFor(
      db.asD1(),
      users.admin,
      'u-legacy',
      { version: legacy.version, displayName: 'Validator Lama', email: '', role: 'validator', isActive: true },
      clock,
    );
    expect(unchanged.email).toBeNull();
    expect(auditRows()).toEqual([]);

    const linked = await updateUserFor(
      db.asD1(),
      users.admin,
      'u-legacy',
      { version: legacy.version, displayName: 'Validator Lama', email: 'lama@example.test', role: 'validator', isActive: true },
      clock,
    );
    expect(linked.email).toBe('lama@example.test');
    expect(await findActiveUserByEmail(db.asD1(), 'lama@example.test')).toMatchObject({ id: 'u-legacy' });
  });

  it('tidak boleh mengosongkan email yang sudah ada', async () => {
    const before = await current('u-finance');
    const error = await failure(
      updateUserFor(db.asD1(), users.admin, 'u-finance', { version: before.version, displayName: 'Finance', email: '', role: 'finance', isActive: true }, clock),
    );
    expect(error.details).toHaveProperty('email');
  });

  it('admin tidak bisa mengubah peran, email, atau menonaktifkan dirinya sendiri', async () => {
    const self = await current(users.admin.id);
    const base = { version: self.version, displayName: 'Admin', email: users.admin.email, role: 'admin', isActive: true };
    for (const [change, field] of [
      [{ role: 'validator' }, 'role'],
      [{ isActive: false }, 'isActive'],
      [{ email: 'lain@example.test' }, 'email'],
    ] as const) {
      const error = await failure(updateUserFor(db.asD1(), users.admin, users.admin.id, { ...base, ...change }, clock));
      expect(error.details).toHaveProperty(field);
    }
    const renamed = await updateUserFor(db.asD1(), users.admin, users.admin.id, { ...base, displayName: 'Admin Utama' }, clock);
    expect(renamed.displayName).toBe('Admin Utama');
  });

  it('menolak dengan 409 kalau data sudah diubah admin lain', async () => {
    const stale = await current('u-finance');
    const body = { version: stale.version, displayName: 'Finance', email: 'finance@example.test', role: 'finance', organId: ids.organA, isActive: true };
    await updateUserFor(db.asD1(), users.admin, 'u-finance', { ...body, displayName: 'Finance Baru' }, clock);
    const error = await failure(updateUserFor(db.asD1(), users.admin, 'u-finance', { ...body, isActive: false }, clock));
    expect(error.code).toBe('conflict');
    expect((await current('u-finance')).isActive).toBe(true);
  });

  it('menolak email milik pengguna lain', async () => {
    const before = await current('u-finance');
    const error = await failure(
      updateUserFor(
        db.asD1(),
        users.admin,
        'u-finance',
        { version: before.version, displayName: 'Finance', email: 'viewer@example.test', role: 'finance', isActive: true },
        clock,
      ),
    );
    expect(error.code).toBe('conflict');
  });

  it('404 untuk pengguna yang tidak ada, 403 untuk non-admin', async () => {
    expect((await failure(updateUserFor(db.asD1(), users.admin, 'tidak-ada', {}, clock))).code).toBe('not_found');
    expect((await failure(updateUserFor(db.asD1(), users.validator, 'u-finance', {}, clock))).code).toBe('forbidden');
  });
});

import { can, ROLES, type CurrentUser, type Role } from '../auth/permissions';
import { AppError, forbidden, invalidInput, notFound } from '../errors';
import { bodyText } from '../input';
import { deleteUserSessionsStatement } from '../repositories/auth';
import { organExists } from '../repositories/reference';
import {
  findManagedUser,
  findUserIdByEmail,
  insertUser,
  listManagedUsers,
  updateUser,
  type ManagedUser,
  type UserFields,
} from '../repositories/users';
import type { Clock } from './transactions';

const systemClock: Clock = {
  now: () => new Date().toISOString(),
  newId: () => crypto.randomUUID(),
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME = 80;
const MAX_EMAIL = 254;

function requireManager(user: CurrentUser) {
  if (!can(user, 'users:manage')) throw forbidden();
}

export async function listUsersFor(db: D1Database, user: CurrentUser): Promise<ManagedUser[]> {
  requireManager(user);
  return listManagedUsers(db);
}

function readEmail(body: Record<string, unknown>, required: boolean): string | null {
  const value = bodyText(body, 'email', { required, max: MAX_EMAIL });
  if (value === null) return null;
  const email = value.toLowerCase();
  if (!EMAIL_PATTERN.test(email)) {
    throw invalidInput('Format email belum benar.', { email: 'Contoh: nama@domain.com' });
  }
  return email;
}

function readRole(body: Record<string, unknown>): Role {
  const value = bodyText(body, 'role', { required: true });
  if (!ROLES.includes(value as Role)) {
    throw invalidInput('Peran tidak dikenal.', { role: 'Pilih salah satu peran.' });
  }
  return value as Role;
}

/** Organ hanya berarti untuk finance (opsional) dan viewer (wajib). */
async function readOrgan(db: D1Database, body: Record<string, unknown>, role: Role): Promise<string | null> {
  if (role === 'admin' || role === 'validator') return null;
  const organId = bodyText(body, 'organId');
  if (!organId) {
    if (role === 'viewer') {
      throw invalidInput('Viewer harus terikat ke satu organ.', { organId: 'Pilih organ untuk viewer.' });
    }
    return null;
  }
  if (!(await organExists(db, organId))) {
    throw invalidInput('Organ tidak dikenal.', { organId: 'Pilih organ yang tersedia.' });
  }
  return organId;
}

async function assertEmailFree(db: D1Database, email: string | null, ownId: string | null) {
  if (!email) return;
  const owner = await findUserIdByEmail(db, email);
  if (owner && owner !== ownId) {
    throw new AppError('conflict', 'Email ini sudah dipakai pengguna lain.', { email: 'Email sudah terdaftar.' });
  }
}

/** Constraint UNIQUE bisa tetap kena kalau dua admin menyimpan email yang sama bersamaan. */
function mapUniqueEmail(error: unknown): never {
  if (error instanceof Error && /UNIQUE/i.test(error.message) && /email/i.test(error.message)) {
    throw new AppError('conflict', 'Email ini sudah dipakai pengguna lain.', { email: 'Email sudah terdaftar.' });
  }
  throw error;
}

function fieldsOf(user: ManagedUser): UserFields {
  return {
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    organId: user.organ?.id ?? null,
    isActive: user.isActive,
  };
}

export async function createUser(
  db: D1Database,
  actor: CurrentUser,
  body: Record<string, unknown>,
  clock: Clock = systemClock,
): Promise<ManagedUser> {
  requireManager(actor);
  const displayName = bodyText(body, 'displayName', { required: true, max: MAX_NAME })!;
  const email = readEmail(body, true)!;
  const role = readRole(body);
  const organId = await readOrgan(db, body, role);
  await assertEmailFree(db, email, null);

  const id = clock.newId();
  const fields: UserFields = { email, displayName, role, organId, isActive: true };
  await insertUser(
    db,
    id,
    fields,
    { id: clock.newId(), userId: actor.id, action: 'user.create', details: { email, displayName, role, organId } },
    clock.now(),
  ).catch(mapUniqueEmail);

  const created = await findManagedUser(db, id);
  if (!created) throw notFound('Pengguna');
  return created;
}

export async function updateUserFor(
  db: D1Database,
  actor: CurrentUser,
  id: string,
  body: Record<string, unknown>,
  clock: Clock = systemClock,
): Promise<ManagedUser> {
  requireManager(actor);
  const current = await findManagedUser(db, id);
  if (!current) throw notFound('Pengguna');

  const version = bodyText(body, 'version', { required: true });
  if (version !== current.version) {
    throw new AppError('conflict', 'Data pengguna ini baru saja diubah admin lain. Muat ulang untuk melihat data terbaru.');
  }

  const displayName = bodyText(body, 'displayName', { required: true, max: MAX_NAME })!;
  // Akun hasil migrasi boleh tetap tanpa email; sekali punya email, email wajib ada.
  const email = readEmail(body, current.email !== null);
  const role = readRole(body);
  const organId = await readOrgan(db, body, role);
  if (typeof body.isActive !== 'boolean') {
    throw invalidInput('Status akun tidak valid.', { isActive: 'Pilih aktif atau nonaktif.' });
  }
  const isActive = body.isActive;

  // Admin tidak bisa mengunci dirinya sendiri; ini juga menjamin selalu ada admin aktif.
  if (current.id === actor.id) {
    if (role !== current.role) {
      throw invalidInput('Kamu tidak bisa mengubah peranmu sendiri.', { role: 'Minta admin lain untuk mengubahnya.' });
    }
    if (!isActive) {
      throw invalidInput('Kamu tidak bisa menonaktifkan akunmu sendiri.', { isActive: 'Minta admin lain untuk menonaktifkannya.' });
    }
    if (email !== current.email) {
      throw invalidInput('Email akunmu sendiri tidak bisa diubah di sini.', { email: 'Minta admin lain untuk mengubahnya.' });
    }
  }

  await assertEmailFree(db, email, id);

  const before = fieldsOf(current);
  const after: UserFields = { email, displayName, role, organId, isActive };
  const changed = (Object.keys(after) as (keyof UserFields)[]).filter(key => after[key] !== before[key]);
  if (changed.length === 0) return current;

  const ok = await updateUser(
    db,
    id,
    before,
    after,
    {
      id: clock.newId(),
      userId: actor.id,
      action: 'user.update',
      details: {
        before: Object.fromEntries(changed.map(key => [key, before[key]])),
        after: Object.fromEntries(changed.map(key => [key, after[key]])),
      },
    },
    clock.now(),
  ).catch(mapUniqueEmail);
  if (!ok) {
    throw new AppError('conflict', 'Data pengguna ini baru saja diubah admin lain. Muat ulang untuk melihat data terbaru.');
  }
  // Akun dinonaktifkan atau emailnya diganti: sesi login yang sudah ada tidak boleh dipakai lagi.
  if (!after.isActive || after.email !== before.email) {
    await deleteUserSessionsStatement(db, id).run();
  }

  const updated = await findManagedUser(db, id);
  if (!updated) throw notFound('Pengguna');
  return updated;
}

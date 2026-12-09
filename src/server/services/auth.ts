import { burnPasswordCheck, generateTemporaryPassword, hashPassword, needsRehash, passwordProblem, verifyPassword } from '../auth/password';
import { can, type CurrentUser } from '../auth/permissions';
import { hashToken, newSessionToken, sessionExpiry } from '../auth/session-token';
import { AppError, forbidden, invalidInput, notFound } from '../errors';
import { bodyText } from '../input';
import {
  findCredentialsByEmail,
  findCredentialsById,
  recentFailures,
  recordFailure,
  rehashPassword,
  savePassword,
  startSession,
} from '../repositories/auth';
import type { Clock } from './transactions';

const systemClock: Clock = {
  now: () => new Date().toISOString(),
  newId: () => crypto.randomUUID(),
};

const MINUTE_MS = 60_000;
/** Jendela pembatasan percobaan login. */
export const FAILURE_WINDOW_MINUTES = 15;
export const MAX_FAILURES_PER_EMAIL = 5;
export const MAX_FAILURES_PER_IP = 20;

const WRONG_CREDENTIALS = 'Email atau kata sandi salah.';

export interface LoginInput {
  email: string;
  password: string;
  ip: string | null;
  userAgent: string | null;
}

export interface LoginResult {
  token: string;
  mustChangePassword: boolean;
}

function readLogin(body: Record<string, unknown>) {
  const email = bodyText(body, 'email', { max: 254 })?.toLowerCase() ?? '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) {
    throw invalidInput('Isi email dan kata sandi.', {
      ...(email ? {} : { email: 'Wajib diisi.' }),
      ...(password ? {} : { password: 'Wajib diisi.' }),
    });
  }
  // Batasi panjang sebelum hashing supaya input raksasa tidak menghabiskan CPU.
  if (password.length > 1024) throw invalidInput(WRONG_CREDENTIALS);
  return { email, password };
}

export async function login(
  db: D1Database,
  body: Record<string, unknown>,
  client: { ip: string | null; userAgent: string | null },
  clock: Clock = systemClock,
): Promise<LoginResult> {
  const { email, password } = readLogin(body);
  const now = clock.now();
  const emailKey = `email:${email}`;
  const ipKey = client.ip ? `ip:${client.ip}` : null;
  const windowStart = new Date(Date.parse(now) - FAILURE_WINDOW_MINUTES * MINUTE_MS).toISOString();

  const failures = await recentFailures(db, ipKey ? [emailKey, ipKey] : [emailKey], windowStart);
  const blocked = [
    { row: failures.get(emailKey), limit: MAX_FAILURES_PER_EMAIL },
    { row: ipKey ? failures.get(ipKey) : undefined, limit: MAX_FAILURES_PER_IP },
  ].filter(entry => entry.row && entry.row.count >= entry.limit);
  if (blocked.length > 0) {
    const unlockAt = Math.max(...blocked.map(entry => Date.parse(entry.row!.oldest) + FAILURE_WINDOW_MINUTES * MINUTE_MS));
    const minutes = Math.max(1, Math.ceil((unlockAt - Date.parse(now)) / MINUTE_MS));
    throw new AppError('too_many_requests', `Terlalu banyak percobaan login. Coba lagi dalam ${minutes} menit.`);
  }

  const credentials = await findCredentialsByEmail(db, email);
  const valid = credentials?.passwordHash
    ? await verifyPassword(password, credentials.passwordHash)
    : (await burnPasswordCheck(password), false);

  if (!credentials || !valid) {
    await recordFailure(
      db,
      [{ id: clock.newId(), key: emailKey }, ...(ipKey ? [{ id: clock.newId(), key: ipKey }] : [])],
      now,
      new Date(Date.parse(now) - 24 * 60 * MINUTE_MS).toISOString(),
      credentials ? { id: clock.newId(), userId: credentials.user.id, action: 'auth.login_failed', details: { ip: client.ip } } : null,
      credentials?.user.id ?? null,
    );
    throw invalidInput(WRONG_CREDENTIALS);
  }
  // Kata sandinya benar, jadi aman memberi tahu alasan sebenarnya.
  if (!credentials.isActive) {
    throw new AppError('forbidden', 'Akunmu sudah dinonaktifkan. Hubungi admin kalau masih butuh akses.');
  }

  if (needsRehash(credentials.passwordHash!)) {
    await rehashPassword(db, credentials.user.id, await hashPassword(password));
  }

  const token = newSessionToken();
  await startSession(
    db,
    { tokenHash: await hashToken(token), userId: credentials.user.id, now, expiresAt: sessionExpiry(now), userAgent: client.userAgent?.slice(0, 200) ?? null },
    emailKey,
    { id: clock.newId(), userId: credentials.user.id, action: 'auth.login', details: { ip: client.ip } },
  );
  return { token, mustChangePassword: credentials.mustChangePassword };
}

/** Ganti kata sandi sendiri. Sesi lain milik pengguna ini dicabut; sesi yang sedang dipakai tetap. */
export async function changeOwnPassword(
  db: D1Database,
  user: CurrentUser,
  body: Record<string, unknown>,
  currentTokenHash: string | null,
  clock: Clock = systemClock,
) {
  const credentials = await findCredentialsById(db, user.id);
  if (!credentials) throw notFound('Pengguna');
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  // Pengguna yang belum pernah punya kata sandi (masuk lewat Access) tidak perlu kata sandi lama.
  if (credentials.passwordHash) {
    if (!currentPassword) throw invalidInput('Isi kata sandi saat ini.', { currentPassword: 'Wajib diisi.' });
    if (currentPassword.length > 1024 || !(await verifyPassword(currentPassword, credentials.passwordHash))) {
      throw invalidInput('Kata sandi saat ini salah.', { currentPassword: 'Kata sandi saat ini salah.' });
    }
  }
  const problem = passwordProblem(newPassword, user.email);
  if (problem) throw invalidInput('Kata sandi baru belum memenuhi syarat.', { newPassword: problem });
  if (newPassword === currentPassword) {
    throw invalidInput('Kata sandi baru harus berbeda.', { newPassword: 'Pakai kata sandi yang berbeda dari sebelumnya.' });
  }

  await savePassword(
    db,
    { userId: user.id, passwordHash: await hashPassword(newPassword), mustChange: false, now: clock.now(), keepTokenHash: currentTokenHash },
    { id: clock.newId(), userId: user.id, action: 'auth.password_change', details: null },
  );
}

/**
 * Admin membuat kata sandi sementara untuk pengguna lain. Hasilnya hanya dikembalikan
 * sekali (tidak disimpan dalam bentuk asli), semua sesi pengguna itu dicabut, dan
 * pengguna wajib menggantinya saat login berikutnya.
 */
export async function issueTemporaryPassword(db: D1Database, actor: CurrentUser, userId: string, clock: Clock = systemClock) {
  if (!can(actor, 'users:manage')) throw forbidden();
  if (userId === actor.id) {
    throw invalidInput('Untuk akunmu sendiri, pakai menu Ganti kata sandi.');
  }
  const target = await findCredentialsById(db, userId);
  if (!target) throw notFound('Pengguna');
  if (!target.user.email) throw invalidInput('Isi email pengguna ini dulu sebelum membuat kata sandi.');
  if (!target.isActive) throw invalidInput('Aktifkan akun ini dulu sebelum membuat kata sandi.');

  const temporaryPassword = generateTemporaryPassword();
  await savePassword(
    db,
    { userId, passwordHash: await hashPassword(temporaryPassword), mustChange: true, now: clock.now(), keepTokenHash: null },
    { id: clock.newId(), userId: actor.id, action: 'auth.password_reset', details: null },
  );
  return { temporaryPassword };
}

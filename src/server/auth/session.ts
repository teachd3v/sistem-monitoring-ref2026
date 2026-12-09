import { AppError } from '../errors';
import { findActiveSession, touchSession } from '../repositories/auth';
import { findActiveUserByEmail } from '../repositories/users';
import type { CurrentUser } from './permissions';
import { hashToken, readSessionToken, sessionExpiry } from './session-token';

export interface AuthEnv {
  DB: D1Database;
  /** Hanya dibaca di mode development (vite dev), dari .dev.vars. */
  DEV_AUTH_EMAIL?: string;
}

export interface AuthOptions {
  /** true hanya saat `vite dev`. Build produksi selalu false. */
  isDev: boolean;
  now?: () => string;
}

export type AuthMethod = 'password' | 'dev';

export interface Authentication {
  user: CurrentUser;
  method: AuthMethod;
  /** Kata sandi sementara dari admin yang belum diganti. */
  mustChangePassword: boolean;
  /** Hash token sesi yang sedang dipakai (hanya untuk login kata sandi). */
  sessionTokenHash: string | null;
}

/** Sesi diperpanjang paling sering sekali per jam supaya tidak menulis ke D1 di setiap request. */
const TOUCH_INTERVAL_MS = 3_600_000;

async function fromSessionCookie(request: Request, env: AuthEnv, now: string): Promise<Authentication | null> {
  const token = readSessionToken(request);
  if (!token) return null;
  const tokenHash = await hashToken(token);
  const session = await findActiveSession(env.DB, tokenHash, now);
  if (!session) return null;
  if (Date.parse(now) - Date.parse(session.lastSeenAt) > TOUCH_INTERVAL_MS) {
    await touchSession(env.DB, tokenHash, now, sessionExpiry(now));
  }
  return { user: session.user, method: 'password', mustChangePassword: session.mustChangePassword, sessionTokenHash: tokenHash };
}

/**
 * Siapa yang sedang login: dari cookie sesi kata sandi, atau DEV_AUTH_EMAIL saat `vite dev`.
 * Gagal dengan 401 kalau belum login, atau 403 kalau email dev tidak dikenal.
 */
export async function authenticate(request: Request, env: AuthEnv, options: AuthOptions): Promise<Authentication> {
  const now = options.now?.() ?? new Date().toISOString();
  const session = await fromSessionCookie(request, env, now);
  if (session) return session;

  if (!options.isDev || !env.DEV_AUTH_EMAIL) {
    throw new AppError('unauthenticated', 'Kamu belum login atau sesimu sudah habis. Silakan login lagi.');
  }
  const email = env.DEV_AUTH_EMAIL.trim().toLowerCase();
  const user = await findActiveUserByEmail(env.DB, email);
  if (!user) throw new AppError('forbidden', `DEV_AUTH_EMAIL ${email} belum terdaftar atau sudah dinonaktifkan.`);
  return { user, method: 'dev', mustChangePassword: false, sessionTokenHash: null };
}

/** Pengguna yang sedang login. */
export async function getCurrentUser(request: Request, env: AuthEnv, options: AuthOptions): Promise<CurrentUser> {
  return (await authenticate(request, env, options)).user;
}

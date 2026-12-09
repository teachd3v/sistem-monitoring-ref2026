import { AppError } from '../errors';
import { findActiveSession, touchSession } from '../repositories/auth';
import { findActiveUserByEmail } from '../repositories/users';
import { ACCESS_JWT_HEADER, normalizeTeamDomain, verifyAccessToken } from './access';
import type { CurrentUser } from './permissions';
import { hashToken, readSessionToken, sessionExpiry } from './session-token';

export interface AuthEnv {
  DB: D1Database;
  /** Hanya untuk masa peralihan dari Cloudflare Access; boleh kosong setelah Access dilepas. */
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  /** Hanya dibaca di mode development (vite dev), dari .dev.vars. */
  DEV_AUTH_EMAIL?: string;
}

export interface AuthOptions {
  /** true hanya saat `vite dev`. Build produksi selalu false. */
  isDev: boolean;
  verify?: typeof verifyAccessToken;
  now?: () => string;
}

export type AuthMethod = 'password' | 'access' | 'dev';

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

async function emailFromAccessOrDev(request: Request, env: AuthEnv, options: AuthOptions): Promise<{ email: string; method: AuthMethod } | null> {
  const token = request.headers.get(ACCESS_JWT_HEADER);
  const teamDomain = normalizeTeamDomain(env.ACCESS_TEAM_DOMAIN ?? '');
  const audience = (env.ACCESS_AUD ?? '').trim();
  if (token && teamDomain && audience) {
    return { email: await (options.verify ?? verifyAccessToken)(token, { teamDomain, audience }), method: 'access' };
  }
  if (options.isDev && env.DEV_AUTH_EMAIL) {
    return { email: env.DEV_AUTH_EMAIL.trim().toLowerCase(), method: 'dev' };
  }
  return null;
}

/**
 * Siapa yang sedang login. Urutan: cookie sesi kata sandi, lalu token Cloudflare Access
 * (masa peralihan), lalu DEV_AUTH_EMAIL di dev. Gagal dengan 401/403 kalau tidak dikenal.
 */
export async function authenticate(request: Request, env: AuthEnv, options: AuthOptions): Promise<Authentication> {
  const now = options.now?.() ?? new Date().toISOString();
  const session = await fromSessionCookie(request, env, now);
  if (session) return session;

  const identity = await emailFromAccessOrDev(request, env, options);
  if (!identity) throw new AppError('unauthenticated', 'Kamu belum login atau sesimu sudah habis. Silakan login lagi.');

  const user = await findActiveUserByEmail(env.DB, identity.email);
  if (!user) {
    throw new AppError('forbidden', `Email ${identity.email} belum terdaftar atau sudah dinonaktifkan. Hubungi admin untuk minta akses.`);
  }
  return { user, method: identity.method, mustChangePassword: false, sessionTokenHash: null };
}

/** Pengguna yang sedang login. */
export async function getCurrentUser(request: Request, env: AuthEnv, options: AuthOptions): Promise<CurrentUser> {
  return (await authenticate(request, env, options)).user;
}

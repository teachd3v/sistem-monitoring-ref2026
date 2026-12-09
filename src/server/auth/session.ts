import { AppError } from '../errors';
import { findActiveUserByEmail } from '../repositories/users';
import { ACCESS_JWT_HEADER, normalizeTeamDomain, verifyAccessToken } from './access';
import type { CurrentUser } from './permissions';

export interface AuthEnv {
  DB: D1Database;
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  /** Hanya dibaca di mode development (vite dev), dari .dev.vars. */
  DEV_AUTH_EMAIL?: string;
}

export interface AuthOptions {
  /** true hanya saat `vite dev`. Build produksi selalu false. */
  isDev: boolean;
  verify?: typeof verifyAccessToken;
}

async function resolveEmail(request: Request, env: AuthEnv, options: AuthOptions): Promise<string> {
  const token = request.headers.get(ACCESS_JWT_HEADER);
  const teamDomain = normalizeTeamDomain(env.ACCESS_TEAM_DOMAIN ?? '');
  const audience = (env.ACCESS_AUD ?? '').trim();

  if (token && teamDomain && audience) {
    return (options.verify ?? verifyAccessToken)(token, { teamDomain, audience });
  }

  if (options.isDev && env.DEV_AUTH_EMAIL) {
    return env.DEV_AUTH_EMAIL.trim().toLowerCase();
  }

  if (!teamDomain || !audience) {
    console.error('ACCESS_TEAM_DOMAIN / ACCESS_AUD belum diisi; semua request ditolak.');
  }
  throw new AppError('unauthenticated', 'Kamu belum login. Muat ulang halaman untuk login.');
}

/** Pengguna yang sedang login. Gagal dengan 401/403 kalau tidak dikenal. */
export async function getCurrentUser(request: Request, env: AuthEnv, options: AuthOptions): Promise<CurrentUser> {
  const email = await resolveEmail(request, env, options);
  const user = await findActiveUserByEmail(env.DB, email);
  if (!user) {
    throw new AppError(
      'forbidden',
      `Email ${email} belum terdaftar atau sudah dinonaktifkan. Hubungi admin untuk minta akses.`,
    );
  }
  return user;
}

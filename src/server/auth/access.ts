import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { AppError } from '../errors';

export const ACCESS_JWT_HEADER = 'cf-access-jwt-assertion';

export interface AccessConfig {
  /** Contoh: https://nama-tim.cloudflareaccess.com */
  teamDomain: string;
  /** Application Audience (AUD) tag dari aplikasi Access. */
  audience: string;
}

// Disimpan per isolate supaya kunci publik Access tidak diunduh di setiap request.
const keySets = new Map<string, JWTVerifyGetKey>();

function keySetFor(teamDomain: string): JWTVerifyGetKey {
  let keySet = keySets.get(teamDomain);
  if (!keySet) {
    keySet = createRemoteJWKSet(new URL('/cdn-cgi/access/certs', teamDomain));
    keySets.set(teamDomain, keySet);
  }
  return keySet;
}

export function normalizeTeamDomain(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`;
}

/**
 * Verifikasi token Cloudflare Access dan kembalikan email penggunanya.
 * Tanda tangan, issuer, audience, dan masa berlaku semuanya dicek.
 */
export async function verifyAccessToken(
  token: string,
  config: AccessConfig,
  getKey: JWTVerifyGetKey = keySetFor(config.teamDomain),
): Promise<string> {
  try {
    const { payload } = await jwtVerify(token, getKey, {
      issuer: config.teamDomain,
      audience: config.audience,
      algorithms: ['RS256'],
    });
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email) throw new Error('Token tidak berisi email.');
    return email;
  } catch (error) {
    console.warn('Verifikasi token Access gagal:', error instanceof Error ? error.message : error);
    throw new AppError('unauthenticated', 'Sesi login tidak valid. Muat ulang halaman untuk login lagi.');
  }
}

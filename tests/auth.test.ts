import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { normalizeTeamDomain, verifyAccessToken } from '../src/server/auth/access';
import { can } from '../src/server/auth/permissions';
import { getCurrentUser, type AuthEnv } from '../src/server/auth/session';
import { assertSameOrigin } from '../src/server/request-guard';
import { migratedDb, type TestD1 } from './support/d1';
import { seedFixture, users } from './support/fixture';

const TEAM = 'https://tim-contoh.cloudflareaccess.com';
const AUD = 'aud-contoh';

let privateKey: CryptoKey;
let jwks: ReturnType<typeof createLocalJWKSet>;

async function token(claims: Record<string, unknown>, options: { audience?: string; issuer?: string; expiresIn?: string } = {}) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setIssuer(options.issuer ?? TEAM)
    .setAudience(options.audience ?? AUD)
    .setIssuedAt()
    .setExpirationTime(options.expiresIn ?? '5m')
    .sign(privateKey);
}

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256' }] });
});

describe('verifyAccessToken', () => {
  const config = { teamDomain: TEAM, audience: AUD };

  it('mengembalikan email huruf kecil dari token yang sah', async () => {
    await expect(verifyAccessToken(await token({ email: 'Admin@Example.TEST' }), config, jwks)).resolves.toBe(
      'admin@example.test',
    );
  });

  it.each([
    ['audience lain', { audience: 'aplikasi-lain' }],
    ['issuer lain', { issuer: 'https://tim-lain.cloudflareaccess.com' }],
    ['kedaluwarsa', { expiresIn: '-1m' }],
  ])('menolak token dengan %s', async (_label, options) => {
    await expect(verifyAccessToken(await token({ email: 'a@example.test' }, options), config, jwks)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('menolak token tanpa email (mis. service token)', async () => {
    await expect(verifyAccessToken(await token({}), config, jwks)).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('menolak token sembarang', async () => {
    await expect(verifyAccessToken('bukan.token.jwt', config, jwks)).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('menormalkan team domain', () => {
    expect(normalizeTeamDomain('tim-contoh.cloudflareaccess.com/')).toBe(TEAM);
    expect(normalizeTeamDomain('  ')).toBe('');
  });
});

describe('getCurrentUser', () => {
  let db: TestD1;
  const env = (overrides: Partial<AuthEnv> = {}): AuthEnv => ({
    DB: db.asD1(),
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: AUD,
    ...overrides,
  });
  const request = (headers: Record<string, string> = {}) => new Request('https://app.example.test/api/me', { headers });
  const verify = (email: string) => async () => email;

  beforeEach(() => {
    db = migratedDb();
    seedFixture(db);
  });

  it('mencocokkan email Access ke pengguna aktif', async () => {
    const user = await getCurrentUser(request({ 'cf-access-jwt-assertion': 'x' }), env(), {
      isDev: false,
      verify: verify('validator@example.test'),
    });
    expect(user).toEqual(users.validator);
  });

  it('menolak request tanpa token di produksi, walau DEV_AUTH_EMAIL terisi', async () => {
    await expect(
      getCurrentUser(request(), env({ DEV_AUTH_EMAIL: 'admin@example.test' }), { isDev: false }),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('menolak semua request kalau Access belum dikonfigurasi', async () => {
    await expect(
      getCurrentUser(request({ 'cf-access-jwt-assertion': 'x' }), env({ ACCESS_AUD: '' }), {
        isDev: false,
        verify: verify('admin@example.test'),
      }),
    ).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('memakai DEV_AUTH_EMAIL hanya di mode dev', async () => {
    const user = await getCurrentUser(request(), env({ DEV_AUTH_EMAIL: 'Admin@example.test' }), { isDev: true });
    expect(user.role).toBe('admin');
  });

  it.each(['asing@example.test', 'nonaktif@example.test'])('menolak email %s', async email => {
    await expect(
      getCurrentUser(request({ 'cf-access-jwt-assertion': 'x' }), env(), { isDev: false, verify: verify(email) }),
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('hak akses', () => {
  it('membedakan peran', () => {
    expect(can(users.validator, 'transactions:validate')).toBe(true);
    expect(can(users.finance, 'transactions:validate')).toBe(false);
    expect(can(users.viewerA, 'transactions:validate')).toBe(false);
    expect(can(users.validator, 'transactions:reopen')).toBe(false);
    expect(can(users.admin, 'transactions:reopen')).toBe(true);
  });
});

describe('assertSameOrigin', () => {
  const post = (headers: Record<string, string>) =>
    new Request('https://app.example.test/api/transactions/x/validate', { method: 'POST', headers });

  it('meloloskan GET tanpa Origin', () => {
    expect(() => assertSameOrigin(new Request('https://app.example.test/api/me'))).not.toThrow();
  });

  it('meloloskan unggahan multipart dari origin sendiri', () => {
    expect(() =>
      assertSameOrigin(post({ origin: 'https://app.example.test', 'content-type': 'multipart/form-data; boundary=x' })),
    ).not.toThrow();
  });

  it('meloloskan POST JSON dari origin sendiri', () => {
    expect(() =>
      assertSameOrigin(post({ origin: 'https://app.example.test', 'content-type': 'application/json; charset=utf-8' })),
    ).not.toThrow();
  });

  it.each([
    ['tanpa Origin', { 'content-type': 'application/json' }, 'forbidden'],
    ['dari situs lain', { origin: 'https://jahat.example', 'content-type': 'application/json' }, 'forbidden'],
    ['form biasa', { origin: 'https://app.example.test', 'content-type': 'text/plain' }, 'invalid_input'],
  ])('menolak POST %s', (_label, headers, code) => {
    expect(() => assertSameOrigin(post(headers))).toThrow(expect.objectContaining({ code }));
  });
});

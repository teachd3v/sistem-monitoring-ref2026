import { beforeEach, describe, expect, it } from 'vitest';
import { can } from '../src/server/auth/permissions';
import { getCurrentUser, type AuthEnv } from '../src/server/auth/session';
import { assertSameOrigin } from '../src/server/request-guard';
import { migratedDb, type TestD1 } from './support/d1';
import { seedFixture, users } from './support/fixture';

describe('getCurrentUser tanpa sesi kata sandi', () => {
  let db: TestD1;
  const env = (overrides: Partial<AuthEnv> = {}): AuthEnv => ({ DB: db.asD1(), ...overrides });
  const request = (headers: Record<string, string> = {}) => new Request('https://app.example.test/api/me', { headers });

  beforeEach(() => {
    db = migratedDb();
    seedFixture(db);
  });

  it('menolak request tanpa cookie sesi di produksi, walau DEV_AUTH_EMAIL terisi', async () => {
    await expect(getCurrentUser(request(), env({ DEV_AUTH_EMAIL: 'admin@example.test' }), { isDev: false })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('tidak lagi mempercayai header token Cloudflare Access', async () => {
    await expect(getCurrentUser(request({ 'cf-access-jwt-assertion': 'apa-saja' }), env(), { isDev: false })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
  });

  it('memakai DEV_AUTH_EMAIL hanya di mode dev', async () => {
    const user = await getCurrentUser(request(), env({ DEV_AUTH_EMAIL: 'Admin@example.test' }), { isDev: true });
    expect(user.role).toBe('admin');
  });

  it.each(['asing@example.test', 'nonaktif@example.test'])('menolak DEV_AUTH_EMAIL %s', async email => {
    await expect(getCurrentUser(request(), env({ DEV_AUTH_EMAIL: email }), { isDev: true })).rejects.toMatchObject({ code: 'forbidden' });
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

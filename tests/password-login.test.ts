import { beforeEach, describe, expect, it } from 'vitest';
import { generateTemporaryPassword, hashPassword, needsRehash, passwordProblem, verifyPassword } from '../src/server/auth/password';
import { authenticate, type AuthEnv } from '../src/server/auth/session';
import { hashToken, SESSION_COOKIE, sessionCookie } from '../src/server/auth/session-token';
import { savePassword } from '../src/server/repositories/auth';
import { changeOwnPassword, issueTemporaryPassword, login, MAX_FAILURES_PER_EMAIL } from '../src/server/services/auth';
import { updateUserFor } from '../src/server/services/users';
import { migratedDb, type TestD1 } from './support/d1';
import { seedFixture, users } from './support/fixture';

let db: TestD1;
let now: string;
let counter = 0;
const clock = { now: () => now, newId: () => `id-${++counter}` };
const client = { ip: '203.0.113.7', userAgent: 'Tes' };
const PASSWORD = 'kopi pagi di bogor';

async function setPassword(userId: string, password: string, mustChange = false) {
  await savePassword(db.asD1(), { userId, passwordHash: await hashPassword(password), mustChange, now, keepTokenHash: null }, null);
}

const env = (): AuthEnv => ({ DB: db.asD1() });
const withCookie = (token: string) => new Request('https://app.example.test/api/me', { headers: { cookie: `lain=1; ${SESSION_COOKIE}=${token}` } });
const sessionCount = (userId: string) => (db.sqlite.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?').get(userId) as { n: number }).n;
const advance = (minutes: number) => {
  now = new Date(Date.parse(now) + minutes * 60_000).toISOString();
};

beforeEach(async () => {
  db = migratedDb();
  seedFixture(db);
  now = '2026-03-01T08:00:00.000Z';
  await setPassword(users.admin.id, PASSWORD);
});

describe('hash kata sandi', () => {
  it('mencocokkan kata sandi yang benar dan menolak yang salah atau rusak', async () => {
    const stored = await hashPassword('rahasia yang panjang');
    expect(stored).toMatch(/^pbkdf2-sha256\$100000\$/);
    expect(await verifyPassword('rahasia yang panjang', stored)).toBe(true);
    expect(await verifyPassword('rahasia yang panjanG', stored)).toBe(false);
    expect(await verifyPassword('apa saja', 'bukan-hash')).toBe(false);
  });

  it('menandai hash dengan iterasi lama untuk dihitung ulang', async () => {
    expect(needsRehash(await hashPassword('rahasia yang panjang', 1000))).toBe(true);
  });

  it('menolak kata sandi yang pendek, umum, atau memuat email', () => {
    expect(passwordProblem('pendek', null)).toMatch(/Minimal/);
    expect(passwordProblem('Password123', null)).toMatch(/umum/);
    expect(passwordProblem('aaaaaaaaaaaa', null)).toMatch(/variasi/);
    expect(passwordProblem('rinawati2026!', 'rinawati@example.test')).toMatch(/email/);
    expect(passwordProblem(PASSWORD, 'admin@example.test')).toBeNull();
  });

  it('membuat kata sandi sementara tanpa karakter yang mirip', () => {
    const temporary = generateTemporaryPassword();
    expect(temporary).toHaveLength(14);
    expect(temporary).not.toMatch(/[0O1lI]/);
    expect(generateTemporaryPassword()).not.toBe(temporary);
  });
});

describe('login', () => {
  it('membuat sesi yang hanya menyimpan hash token, lalu dikenali lewat cookie', async () => {
    const result = await login(db.asD1(), { email: 'Admin@Example.test', password: PASSWORD }, client, clock);
    expect(result.mustChangePassword).toBe(false);

    const stored = db.sqlite.prepare('SELECT token_hash, expires_at FROM sessions').all() as { token_hash: string; expires_at: string }[];
    expect(stored).toHaveLength(1);
    expect(stored[0].token_hash).toBe(await hashToken(result.token));
    expect(stored[0].token_hash).not.toBe(result.token);
    expect(stored[0].expires_at).toBe('2026-03-31T08:00:00.000Z');

    const auth = await authenticate(withCookie(result.token), env(), { isDev: false, now: clock.now });
    expect(auth).toMatchObject({ user: users.admin, method: 'password', mustChangePassword: false });
    expect(sessionCookie(result.token)).toContain('HttpOnly; Secure; SameSite=Strict');
  });

  it('memberi pesan yang sama untuk email tak dikenal dan kata sandi salah', async () => {
    const wrong = login(db.asD1(), { email: 'admin@example.test', password: 'salah sekali ya' }, client, clock);
    await expect(wrong).rejects.toMatchObject({ code: 'invalid_input', message: 'Email atau kata sandi salah.' });
    const unknown = login(db.asD1(), { email: 'siapa@example.test', password: 'salah sekali ya' }, client, clock);
    await expect(unknown).rejects.toMatchObject({ code: 'invalid_input', message: 'Email atau kata sandi salah.' });
    const actions = db.sqlite.prepare("SELECT action FROM audit_log WHERE action LIKE 'auth.%'").all();
    expect(actions).toEqual([{ action: 'auth.login_failed' }]);
  });

  it('mengunci email setelah terlalu banyak gagal, lalu membuka lagi setelah 15 menit', async () => {
    for (let i = 0; i < MAX_FAILURES_PER_EMAIL; i++) {
      await expect(login(db.asD1(), { email: 'admin@example.test', password: 'tebakan salah' }, client, clock)).rejects.toMatchObject({ code: 'invalid_input' });
    }
    // Kata sandi benar pun ditolak selama terkunci.
    await expect(login(db.asD1(), { email: 'admin@example.test', password: PASSWORD }, client, clock)).rejects.toMatchObject({
      code: 'too_many_requests',
      message: expect.stringContaining('15 menit'),
    });
    advance(16);
    await expect(login(db.asD1(), { email: 'admin@example.test', password: PASSWORD }, client, clock)).resolves.toMatchObject({ mustChangePassword: false });
    // Login berhasil menghapus catatan gagal milik email ini.
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM login_failures WHERE key LIKE 'email:%'").get()).toEqual({ n: 0 });
  });

  it('memberi tahu akun nonaktif hanya kalau kata sandinya benar', async () => {
    db.sqlite.prepare("UPDATE users SET is_active = 0 WHERE id = ?").run(users.validator.id);
    await setPassword(users.validator.id, PASSWORD);
    await expect(login(db.asD1(), { email: 'validator@example.test', password: 'tebakan salah' }, client, clock)).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(login(db.asD1(), { email: 'validator@example.test', password: PASSWORD }, client, clock)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('menolak isian kosong dengan menunjuk kolomnya', async () => {
    await expect(login(db.asD1(), { email: '', password: '' }, client, clock)).rejects.toMatchObject({
      code: 'invalid_input',
      details: { email: 'Wajib diisi.', password: 'Wajib diisi.' },
    });
  });
});

describe('sesi', () => {
  it('menolak sesi kedaluwarsa dan memperpanjang sesi yang dipakai', async () => {
    const { token } = await login(db.asD1(), { email: 'admin@example.test', password: PASSWORD }, client, clock);
    advance(24 * 60);
    await authenticate(withCookie(token), env(), { isDev: false, now: clock.now });
    const { expires_at } = db.sqlite.prepare('SELECT expires_at FROM sessions').get() as { expires_at: string };
    expect(expires_at).toBe('2026-04-01T08:00:00.000Z');

    advance(31 * 24 * 60);
    await expect(authenticate(withCookie(token), env(), { isDev: false, now: clock.now })).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('mencabut sesi saat akun dinonaktifkan', async () => {
    await setPassword(users.validator.id, PASSWORD);
    const { token } = await login(db.asD1(), { email: 'validator@example.test', password: PASSWORD }, client, clock);
    const current = db.sqlite.prepare('SELECT * FROM users WHERE id = ?').get(users.validator.id) as Record<string, unknown>;
    const version = JSON.stringify([current.email, current.display_name, current.role, current.organ_id, true]);
    await updateUserFor(db.asD1(), users.admin, users.validator.id, { displayName: 'Validator', email: 'validator@example.test', role: 'validator', isActive: false, version }, clock);
    expect(sessionCount(users.validator.id)).toBe(0);
    await expect(authenticate(withCookie(token), env(), { isDev: false, now: clock.now })).rejects.toMatchObject({ code: 'unauthenticated' });
  });
});

describe('kata sandi sementara dan ganti kata sandi', () => {
  it('alur penuh: admin buat sandi sementara, pengguna login lalu wajib ganti', async () => {
    await setPassword(users.validator.id, 'sandi lama validator');
    await login(db.asD1(), { email: 'validator@example.test', password: 'sandi lama validator' }, client, clock);

    const { temporaryPassword } = await issueTemporaryPassword(db.asD1(), users.admin, users.validator.id, clock);
    expect(sessionCount(users.validator.id)).toBe(0);
    const stored = db.sqlite.prepare('SELECT password_hash FROM users WHERE id = ?').get(users.validator.id) as { password_hash: string };
    expect(stored.password_hash).not.toContain(temporaryPassword);

    const first = await login(db.asD1(), { email: 'validator@example.test', password: temporaryPassword }, client, clock);
    expect(first.mustChangePassword).toBe(true);
    const auth = await authenticate(withCookie(first.token), env(), { isDev: false, now: clock.now });
    expect(auth.mustChangePassword).toBe(true);

    // Sesi lain di perangkat kedua ikut dicabut saat kata sandi diganti; sesi yang dipakai tetap.
    await login(db.asD1(), { email: 'validator@example.test', password: temporaryPassword }, client, clock);
    expect(sessionCount(users.validator.id)).toBe(2);
    await changeOwnPassword(db.asD1(), users.validator, { currentPassword: temporaryPassword, newPassword: 'teh manis sore hari' }, auth.sessionTokenHash, clock);
    expect(sessionCount(users.validator.id)).toBe(1);
    const after = await authenticate(withCookie(first.token), env(), { isDev: false, now: clock.now });
    expect(after.mustChangePassword).toBe(false);
    await expect(login(db.asD1(), { email: 'validator@example.test', password: temporaryPassword }, client, clock)).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('hanya admin yang boleh membuat kata sandi sementara, bukan untuk dirinya sendiri', async () => {
    await expect(issueTemporaryPassword(db.asD1(), users.validator, users.viewerA.id, clock)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(issueTemporaryPassword(db.asD1(), users.admin, users.admin.id, clock)).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(issueTemporaryPassword(db.asD1(), users.admin, 'u-inactive', clock)).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(issueTemporaryPassword(db.asD1(), users.admin, 'tidak-ada', clock)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('menolak kata sandi lama yang salah dan kata sandi baru yang lemah', async () => {
    await expect(
      changeOwnPassword(db.asD1(), users.admin, { currentPassword: 'bukan ini', newPassword: 'teh manis sore hari' }, null, clock),
    ).rejects.toMatchObject({ details: { currentPassword: 'Kata sandi saat ini salah.' } });
    await expect(changeOwnPassword(db.asD1(), users.admin, { currentPassword: PASSWORD, newPassword: 'pendek' }, null, clock)).rejects.toMatchObject({
      details: { newPassword: expect.stringContaining('Minimal') },
    });
  });

  it('pengguna yang belum punya kata sandi boleh membuatnya tanpa kata sandi lama', async () => {
    await changeOwnPassword(db.asD1(), users.finance, { newPassword: 'teh manis sore hari' }, null, clock);
    await expect(login(db.asD1(), { email: 'finance@example.test', password: 'teh manis sore hari' }, client, clock)).resolves.toBeTruthy();
  });
});

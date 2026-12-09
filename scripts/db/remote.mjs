// Mengisi D1 & R2 di akun Cloudflare lewat CLI `cf` (harus sudah `npx cf auth login`).
//
//   node scripts/db/remote.mjs seed <database-id> [dir]      -> isi seed.sql ke D1 remote (database harus kosong)
//   node scripts/db/remote.mjs upload <bucket> [dir]         -> upload file R2 dari hasil impor
//   node scripts/db/remote.mjs user <database-id> <email> <admin|validator|finance|viewer> [kode-organ|-] [nama]
//   node scripts/db/remote.mjs users <database-id>           -> daftar pengguna
//   node scripts/db/remote.mjs password <database-id> <email> -> kata sandi sementara (admin pertama,
//                                                               atau admin lupa sandi tanpa admin lain)
//
// Skema dipasang terpisah: npx cf d1 migrations apply <database-id> --dir db/migrations

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveFromRoot } from '../legacy-import/lib.mjs';
import { generateTemporaryPassword, hashPassword } from '../../src/server/auth/password.ts';
import { splitSql } from './sql.mjs';

const CF_BIN = resolveFromRoot('node_modules/cf/bin/cf');
// Batas aman satu batch D1: jumlah statement dan ukuran request.
const BATCH_STATEMENTS = 40;
const BATCH_BYTES = 250_000;

function cf(args) {
  const result = spawnSync(process.execPath, [CF_BIN, ...args, '--quiet'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(`cf ${args.slice(0, 3).join(' ')} gagal:\n${(result.stderr || result.stdout).trim()}`);
  }
  const output = result.stdout.trim();
  const json = output.slice(output.search(/[[{]/));
  return json ? JSON.parse(json) : null;
}

/** Jalankan satu query; hasil berupa { columns, rows }. */
function query(databaseId, sql, params = []) {
  const result = cf(['d1', 'raw', databaseId, '--body', JSON.stringify({ sql, params })]);
  const first = Array.isArray(result) ? result[0] : result?.result?.[0];
  return first?.results ?? { columns: [], rows: [] };
}

function seed(databaseId, dir) {
  if (!databaseId) throw new Error('Pakai: seed <database-id> [dir]');
  const outDir = resolveFromRoot(dir ?? 'migration-out/ref2026');
  const seedFile = path.join(outDir, 'seed.sql');
  if (!fs.existsSync(seedFile)) throw new Error(`${seedFile} tidak ada. Jalankan dulu: npm run legacy:import`);

  const [existing] = query(databaseId, 'SELECT COUNT(*) FROM periods').rows;
  if (existing[0] > 0) throw new Error('Database remote sudah berisi data. Seed hanya untuk database kosong.');

  const statements = splitSql(fs.readFileSync(seedFile, 'utf8'));
  const batches = [];
  let current = [];
  let size = 0;
  for (const sql of statements) {
    if (current.length > 0 && (current.length >= BATCH_STATEMENTS || size + sql.length > BATCH_BYTES)) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push({ sql });
    size += sql.length;
  }
  if (current.length > 0) batches.push(current);

  // File batch berisi data donatur: disimpan di folder hasil impor (di-ignore git) dan langsung dihapus.
  const batchFile = path.join(outDir, '.remote-batch.json');
  try {
    batches.forEach((batch, index) => {
      fs.writeFileSync(batchFile, JSON.stringify(batch));
      cf(['d1', 'raw', databaseId, '--batch', `@${batchFile}`]);
      console.log(`  batch ${index + 1}/${batches.length} (${batch.length} statement)`);
    });
  } finally {
    fs.rmSync(batchFile, { force: true });
  }
  console.log(`✓ ${statements.length} statement masuk ke D1 remote.`);
}

function upload(bucket, dir) {
  if (!bucket) throw new Error('Pakai: upload <bucket> [dir]');
  const outDir = resolveFromRoot(dir ?? 'migration-out/ref2026');
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'r2-manifest.json'), 'utf8'));
  manifest.forEach((item, index) => {
    cf(['r2', 'objects', 'put', item.key, '--bucket-name', bucket, '--content-type', item.contentType, '--file', path.join(outDir, 'r2', item.key)]);
    if ((index + 1) % 10 === 0 || index + 1 === manifest.length) console.log(`  ${index + 1}/${manifest.length} file`);
  });
  console.log(`✓ ${manifest.length} file diupload ke R2 ${bucket}.`);
}

const ROLES = ['admin', 'validator', 'finance', 'viewer'];

function user(databaseId, email, role, organCode, ...nameParts) {
  if (!databaseId || !email || !ROLES.includes(role)) {
    throw new Error(`Pakai: user <database-id> <email> <${ROLES.join('|')}> [kode-organ|-] [nama]`);
  }
  let organId = '';
  if (organCode && organCode !== '-') {
    const [row] = query(databaseId, 'SELECT id FROM organs WHERE code = ?', [organCode]).rows;
    if (!row) throw new Error(`Organ ${organCode} tidak ditemukan.`);
    organId = row[0];
  }
  const normalized = email.trim().toLowerCase();
  query(
    databaseId,
    `INSERT INTO users (id, email, display_name, role, organ_id) VALUES (?, ?, ?, ?, NULLIF(?, ''))
     ON CONFLICT (email) DO UPDATE SET display_name = excluded.display_name, role = excluded.role,
       organ_id = excluded.organ_id, is_active = 1`,
    [crypto.randomUUID(), normalized, nameParts.join(' ') || normalized, role, organId],
  );
  console.log(`Pengguna ${normalized} (${role}) siap.`);
}

function users(databaseId) {
  const { rows } = query(
    databaseId,
    'SELECT u.email, u.role, o.code, u.display_name, u.is_active FROM users u LEFT JOIN organs o ON o.id = u.organ_id ORDER BY u.role, u.email',
  );
  for (const [email, role, organ, name, active] of rows) console.log(`${email}\t${role}\t${organ ?? '-'}\t${name}${active ? '' : '\t(nonaktif)'}`);
}

/**
 * Jalan keluar kalau tidak ada admin yang bisa login. Kata sandi hanya dicetak sekali di
 * terminal; semua sesi pengguna itu dicabut dan ia wajib mengganti kata sandi saat login.
 */
async function password(databaseId, email) {
  if (!databaseId || !email) throw new Error('Pakai: password <database-id> <email>');
  const normalized = email.trim().toLowerCase();
  const [row] = query(databaseId, 'SELECT id FROM users WHERE email = ? AND is_active = 1', [normalized]).rows;
  if (!row) throw new Error(`Pengguna aktif dengan email ${normalized} tidak ditemukan.`);
  const temporary = generateTemporaryPassword();
  const now = new Date().toISOString();
  query(databaseId, 'UPDATE users SET password_hash = ?, must_change_password = 1, password_changed_at = ? WHERE id = ?', [
    await hashPassword(temporary),
    now,
    row[0],
  ]);
  query(databaseId, 'DELETE FROM sessions WHERE user_id = ?', [row[0]]);
  query(
    databaseId,
    `INSERT INTO audit_log (id, user_id, action, entity_type, entity_id, details, created_at)
     VALUES (?, NULL, 'auth.password_reset', 'user', ?, '{"via":"script"}', ?)`,
    [crypto.randomUUID(), row[0], now],
  );
  console.log(`Kata sandi sementara ${normalized}: ${temporary}
Hanya tampil sekali; wajib diganti saat login pertama.`);
}

const commands = { seed, upload, user, users, password };
const [command, ...args] = process.argv.slice(2);
if (!commands[command]) {
  console.error('Pakai: node scripts/db/remote.mjs <seed|upload|user|users|password> [argumen]');
  process.exit(1);
}
try {
  await commands[command](...args);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

// Mengelola D1 & R2 lokal lewat Local Explorer API milik dev server (npm run dev:vinext).
// `cf d1 migrations apply --local` butuh UUID database remote; sebelum database remote
// dibuat, skrip ini yang dipakai untuk lokal.
//
//   node scripts/db/local.mjs migrate            -> terapkan db/migrations/*.sql yang belum jalan
//   node scripts/db/local.mjs seed [dir]         -> isi seed.sql + upload file R2 dari hasil impor
//   node scripts/db/local.mjs reset              -> hapus semua tabel (data lokal saja)
//   node scripts/db/local.mjs user <email> <role> [kode-organ|-] [nama]
import fs from 'node:fs';
import path from 'node:path';
import { resolveFromRoot } from '../legacy-import/lib.mjs';

const BASE = process.env.LOCAL_EXPLORER_URL ?? 'http://localhost:3001/cdn-cgi/local/explorer/api';
const DB_BINDING = 'DB';
const BUCKET_BINDING = 'FILES';
const MIGRATIONS_DIR = resolveFromRoot('db/migrations');

async function api(pathname, init) {
  let response;
  try {
    response = await fetch(`${BASE}${pathname}`, init);
  } catch {
    throw new Error(`Dev server tidak bisa dihubungi di ${BASE}. Jalankan dulu: npm run dev:vinext`);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok || body?.success === false) {
    throw new Error(`${init?.method ?? 'GET'} ${pathname} gagal (${response.status}): ${JSON.stringify(body?.errors ?? body)}`);
  }
  return body;
}

async function findLocalResource(kind, binding) {
  const { result } = await api('/local/workers');
  const self = result.find(worker => worker.isSelf);
  const found = self?.bindings?.[kind]?.find(item => item.bindingName === binding);
  if (!found) throw new Error(`Binding ${binding} tidak ditemukan. Cek cloudflare.config.ts.`);
  return found.id;
}

/** Pecah SQL jadi statement, aman untuk titik koma di dalam string dan komentar. */
export function splitSql(sql) {
  const statements = [];
  let current = '';
  let inString = false;
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    if (!inString && char === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i);
      i = end === -1 ? sql.length : end;
      current += '\n';
      continue;
    }
    if (char === "'") {
      if (inString && sql[i + 1] === "'") {
        current += "''";
        i++;
        continue;
      }
      inString = !inString;
    }
    if (char === ';' && !inString) {
      if (current.trim()) statements.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (inString) throw new Error('SQL tidak valid: ada string yang tidak ditutup.');
  if (current.trim()) statements.push(current.trim());
  return statements;
}

async function query(databaseId, sql, params = []) {
  const { result } = await api(`/d1/database/${databaseId}/raw`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sql, params }),
  });
  return result[0]?.results ?? { columns: [], rows: [] };
}

async function migrate() {
  const databaseId = await findLocalResource('d1', DB_BINDING);
  await query(
    databaseId,
    'CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)',
  );
  const applied = new Set((await query(databaseId, 'SELECT name FROM d1_migrations')).rows.map(row => row[0]));
  const files = fs.readdirSync(MIGRATIONS_DIR).filter(name => name.endsWith('.sql')).sort();
  let count = 0;
  for (const name of files) {
    if (applied.has(name)) continue;
    const statements = splitSql(fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8'));
    for (const statement of statements) await query(databaseId, statement);
    await query(databaseId, 'INSERT INTO d1_migrations (name) VALUES (?)', [name]);
    console.log(`  ✓ ${name} (${statements.length} statement)`);
    count++;
  }
  console.log(count ? `${count} migrasi diterapkan.` : 'Semua migrasi sudah diterapkan.');
}

async function seed(dir) {
  const outDir = resolveFromRoot(dir ?? 'migration-out/ref2026');
  const seedFile = path.join(outDir, 'seed.sql');
  if (!fs.existsSync(seedFile)) throw new Error(`${seedFile} tidak ada. Jalankan dulu: npm run legacy:import`);

  const databaseId = await findLocalResource('d1', DB_BINDING);
  const [existing] = (await query(databaseId, 'SELECT COUNT(*) FROM periods')).rows;
  if (existing[0] > 0) throw new Error('Database lokal sudah berisi data. Jalankan `reset` lalu `migrate` dulu kalau mau seed ulang.');

  const statements = splitSql(fs.readFileSync(seedFile, 'utf8'));
  for (const statement of statements) await query(databaseId, statement);
  console.log(`  ✓ seed.sql (${statements.length} statement)`);

  const bucket = await findLocalResource('r2', BUCKET_BINDING);
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'r2-manifest.json'), 'utf8'));
  for (const item of manifest) {
    const body = fs.readFileSync(path.join(outDir, 'r2', item.key));
    await api(`/r2/buckets/${bucket}/objects/${encodeURIComponent(item.key)}`, {
      method: 'PUT',
      headers: { 'content-type': item.contentType },
      body,
    });
  }
  console.log(`  ✓ ${manifest.length} file diupload ke R2 lokal`);
}

async function reset() {
  const databaseId = await findLocalResource('d1', DB_BINDING);
  // Urutan terbalik dari pembuatan, supaya tabel anak dihapus sebelum tabel induk.
  const tables = (
    await query(
      databaseId,
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY rowid DESC",
    )
  ).rows.map(row => row[0]);
  for (const table of tables) await query(databaseId, `DROP TABLE IF EXISTS "${table}"`);
  console.log(`${tables.length} tabel lokal dihapus.`);
}

const ROLES = ['admin', 'validator', 'finance', 'viewer'];

/** Tambah atau perbarui pengguna lokal untuk login dev (DEV_AUTH_EMAIL). */
async function user(email, role, organCode, ...nameParts) {
  if (!email || !ROLES.includes(role)) throw new Error(`Pakai: user <email> <${ROLES.join('|')}> [kode-organ|-] [nama]`);
  const databaseId = await findLocalResource('d1', DB_BINDING);
  let organId = null;
  if (organCode && organCode !== '-') {
    const [row] = (await query(databaseId, 'SELECT id FROM organs WHERE code = ?', [organCode])).rows;
    if (!row) throw new Error(`Organ ${organCode} tidak ditemukan.`);
    organId = row[0];
  }
  const normalized = email.trim().toLowerCase();
  await query(
    databaseId,
    // API lokal tidak menerima parameter null, jadi organ kosong dikirim sebagai ''.
    `INSERT INTO users (id, email, display_name, role, organ_id) VALUES (?, ?, ?, ?, NULLIF(?, ''))
     ON CONFLICT (email) DO UPDATE SET display_name = excluded.display_name, role = excluded.role,
       organ_id = excluded.organ_id, is_active = 1`,
    [crypto.randomUUID(), normalized, nameParts.join(' ') || normalized, role, organId ?? ''],
  );
  console.log(`Pengguna ${normalized} (${role}) siap.`);
}

const [command, ...args] = process.argv.slice(2);
const commands = { migrate, seed: () => seed(args[0]), reset, user: () => user(...args) };
if (!commands[command]) {
  console.error('Pakai: node scripts/db/local.mjs <migrate|seed|reset|user> [argumen]');
  process.exit(1);
}
commands[command]().catch(error => {
  console.error(error.message);
  process.exit(1);
});

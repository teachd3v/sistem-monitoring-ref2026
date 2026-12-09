// Verifikasi hasil impor: muat skema + seed ke SQLite (mesin yang sama dengan D1),
// lalu cocokkan angka-angkanya dengan perhitungan dashboard lama langsung dari CSV.
//
// Pemakaian:
//   npm run legacy:verify -- [--backup-dir backup-ramadan-2026] [--out-dir migration-out/ref2026]

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs, readCsv, resolveFromRoot } from './lib.mjs';
import { LEGACY_REJECT_MARKER } from './ref2026-master.mjs';

const args = parseArgs(process.argv.slice(2), {
  'backup-dir': resolveFromRoot('backup-ramadan-2026'),
  'out-dir': resolveFromRoot('migration-out', 'ref2026'),
});
const backupDir = path.resolve(args['backup-dir']);
const outDir = path.resolve(args['out-dir']);
const migrationsDir = resolveFromRoot('db', 'migrations');

let failures = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${label}${ok ? '' : `\n      hasil:    ${JSON.stringify(actual)}\n      harapan:  ${JSON.stringify(expected)}`}`);
}

function sortedEntries(object) {
  return Object.entries(object).sort(([a], [b]) => a.localeCompare(b));
}

// ── Angka acuan dari CSV, memakai aturan dashboard lama ────────────────────

const financeRows = readCsv(path.join(backupDir, 'finance_rows.csv'));
const eventRows = readCsv(path.join(backupDir, 'events_rows.csv'));
const partnershipRows = readCsv(path.join(backupDir, 'kemitraan_rows.csv'));

const legacyAmount = (raw) => parseInt(raw.replace(/Rp\s*/g, '').replace(/\./g, ''), 10) || 0;
const legacyStatus = (row) => {
  const validator = row.nama_validator.trim();
  if (validator === LEGACY_REJECT_MARKER) return 'rejected';
  if (row.catatan.trim() !== '') return 'review';
  if (validator !== '') return 'validated';
  return 'pending';
};

const legacyStatusCounts = {};
for (const row of financeRows) legacyStatusCounts[legacyStatus(row)] = (legacyStatusCounts[legacyStatus(row)] ?? 0) + 1;

const validatedRows = financeRows.filter(row => legacyStatus(row) === 'validated');
const legacyTotal = validatedRows.reduce((sum, row) => sum + legacyAmount(row.amount), 0);
const legacyBarang = validatedRows
  .filter(row => row.kategori.toLowerCase().includes('barang'))
  .reduce((sum, row) => sum + legacyAmount(row.amount), 0);
const legacyDonors = new Set(validatedRows.map(row => row.nama_donatur.trim()).filter(Boolean)).size;

const legacyByCampaign = {};
const legacyByProgramOrgan = {};
for (const row of validatedRows) {
  legacyByCampaign[row.campaign] = (legacyByCampaign[row.campaign] ?? 0) + legacyAmount(row.amount);
  legacyByProgramOrgan[row.pelaksana_program] = (legacyByProgramOrgan[row.pelaksana_program] ?? 0) + legacyAmount(row.amount);
}

// ── Muat ke SQLite ──────────────────────────────────────────────────────────

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = ON;');
for (const file of fs.readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort()) {
  db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
}
db.exec(fs.readFileSync(path.join(outDir, 'seed.sql'), 'utf8'));

const all = (sql, ...params) => db.prepare(sql).all(...params);
const one = (sql, ...params) => db.prepare(sql).get(...params);

console.log('\n# Integritas');
check('integrity_check', one('PRAGMA integrity_check').integrity_check, 'ok');
check('foreign_key_check kosong', all('PRAGMA foreign_key_check').length, 0);

console.log('\n# Jumlah baris');
check('transactions = baris finance', one('SELECT count(*) AS n FROM transactions').n, financeRows.length);
check('events = baris events', one('SELECT count(*) AS n FROM events').n, eventRows.length);
check('partnerships = baris kemitraan', one('SELECT count(*) AS n FROM partnerships').n, partnershipRows.length);
check('semua FT number unik', one('SELECT count(DISTINCT ft_number) AS n FROM transactions').n, financeRows.length);

console.log('\n# Angka dashboard (aturan lama vs data baru)');
const statusCounts = Object.fromEntries(all('SELECT status, count(*) AS n FROM transactions GROUP BY status').map(r => [r.status, r.n]));
check('breakdown status', sortedEntries(statusCounts), sortedEntries(legacyStatusCounts));
check('total donasi tervalidasi', one("SELECT sum(amount) AS n FROM transactions WHERE status = 'validated'").n, legacyTotal);
check('total donasi barang', one("SELECT coalesce(sum(amount), 0) AS n FROM transactions WHERE status = 'validated' AND category = 'barang'").n, legacyBarang);
check('jumlah donatur unik', one("SELECT count(DISTINCT donor_name) AS n FROM transactions WHERE status = 'validated' AND donor_name <> ''").n, legacyDonors);

const byCampaign = Object.fromEntries(all(`
  SELECT coalesce(c.name, '') AS name, sum(t.amount) AS total
  FROM transactions t LEFT JOIN campaigns c ON c.id = t.campaign_id
  WHERE t.status = 'validated' GROUP BY c.name`).map(r => [r.name, r.total]));
check('total per campaign', sortedEntries(byCampaign), sortedEntries(legacyByCampaign));

const byProgramOrgan = Object.fromEntries(all(`
  SELECT coalesce(o.code, '') AS code, sum(t.amount) AS total
  FROM transactions t LEFT JOIN organs o ON o.id = t.program_organ_id
  WHERE t.status = 'validated' GROUP BY o.code`).map(r => [r.code, r.total]));
check('total per organ pelaksana', sortedEntries(byProgramOrgan), sortedEntries(legacyByProgramOrgan));

console.log('\n# Berkas R2');
const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'r2-manifest.json'), 'utf8'));
const attachmentRows = all('SELECT r2_key, content_type, size_bytes FROM attachments ORDER BY r2_key');
check('manifest = tabel attachments',
  manifest.map(o => [o.key, o.contentType, o.size]).sort(),
  attachmentRows.map(a => [a.r2_key, a.content_type, a.size_bytes]).sort());
const badFiles = attachmentRows.filter(a => {
  const filePath = path.join(outDir, 'r2', ...a.r2_key.split('/'));
  return !fs.existsSync(filePath) || fs.statSync(filePath).size !== a.size_bytes;
});
check('setiap berkas ada dan ukurannya cocok', badFiles.map(a => a.r2_key), []);

console.log('\n# Semua tanggal di dalam periode');
const outOfPeriod = one(`
  SELECT
    (SELECT count(*) FROM transactions t JOIN periods p ON p.id = t.period_id
       WHERE substr(t.transacted_at, 1, 10) NOT BETWEEN p.starts_on AND p.ends_on) AS transactions,
    (SELECT count(*) FROM events e JOIN periods p ON p.id = e.period_id
       WHERE e.held_on NOT BETWEEN p.starts_on AND p.ends_on) AS events,
    (SELECT count(*) FROM partnerships k JOIN periods p ON p.id = k.period_id
       WHERE k.agreed_on NOT BETWEEN p.starts_on AND p.ends_on) AS partnerships`);
check('tidak ada tanggal di luar periode', { ...outOfPeriod }, { transactions: 0, events: 0, partnerships: 0 });

console.log('\n# Constraint menolak data tidak valid');
const anyPeriod = one('SELECT id FROM periods').id;
const anyOrgan = one('SELECT id FROM organs').id;
const anyEvent = one('SELECT id FROM events').id;
const anyPartnership = one('SELECT id FROM partnerships').id;
const rejects = (label, sql, ...params) => {
  let rejected = false;
  try { db.prepare(sql).run(...params); } catch { rejected = true; }
  check(label, rejected, true);
};
rejects('transaksi tervalidasi tanpa campaign',
  `INSERT INTO transactions (id, period_id, ft_number, transacted_at, amount, source_organ_id, status)
   VALUES ('t-x', ?, 'FT-X', '2026-03-01 10:00:00', 1000, ?, 'validated')`, anyPeriod, anyOrgan);
rejects('format waktu transaksi salah',
  `INSERT INTO transactions (id, period_id, ft_number, transacted_at, amount, source_organ_id)
   VALUES ('t-y', ?, 'FT-Y', '01/03/2026', 1000, ?)`, anyPeriod, anyOrgan);
rejects('nominal negatif',
  `INSERT INTO transactions (id, period_id, ft_number, transacted_at, amount, source_organ_id)
   VALUES ('t-z', ?, 'FT-Z', '2026-03-01 10:00:00', -1, ?)`, anyPeriod, anyOrgan);
rejects('FT number duplikat',
  `INSERT INTO transactions (id, period_id, ft_number, transacted_at, amount, source_organ_id)
   SELECT 't-dup', period_id, ft_number, transacted_at, amount, source_organ_id FROM transactions LIMIT 1`);
rejects('viewer tanpa organ',
  `INSERT INTO users (id, display_name, role) VALUES ('u-x', 'Viewer', 'viewer')`);
rejects('email tidak huruf kecil',
  `INSERT INTO users (id, email, display_name, role) VALUES ('u-y', 'A@B.C', 'Admin', 'admin')`);
rejects('lampiran punya dua pemilik',
  `INSERT INTO attachments (id, event_id, partnership_id, kind, r2_key, content_type, size_bytes)
   VALUES ('a-x', ?, ?, 'documentation', 'x/y', 'image/webp', 1)`, anyEvent, anyPartnership);
rejects('dokumen PKS milik event',
  `INSERT INTO attachments (id, event_id, kind, r2_key, content_type, size_bytes)
   VALUES ('a-y', ?, 'agreement', 'x/z', 'application/pdf', 1)`, anyEvent);
rejects('dua periode aktif',
  `INSERT INTO periods (id, code, name, starts_on, ends_on, target_amount, is_active)
   VALUES ('p-x', 'X', 'X', '2027-01-01', '2027-02-01', 0, 1)`);
rejects('kode unik campaign kembar dalam satu periode',
  `INSERT INTO campaigns (id, period_id, name, organ_id, default_donation_type, unique_code)
   SELECT 'c-x', period_id, 'Duplikat', organ_id, default_donation_type, unique_code
   FROM campaigns WHERE unique_code IS NOT NULL LIMIT 1`);

console.log(`\n${failures === 0 ? 'Semua pemeriksaan lolos.' : `${failures} pemeriksaan gagal.`}`);
process.exit(failures === 0 ? 0 : 1);

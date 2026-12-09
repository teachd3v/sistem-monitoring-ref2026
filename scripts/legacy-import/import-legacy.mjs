// Ubah backup Supabase REF 2026 menjadi seed SQL untuk D1 dan berkas siap unggah ke R2.
//
// Pemakaian:
//   npm run legacy:import -- [--backup-dir backup-ramadan-2026] [--out-dir migration-out/ref2026]
//
// Hasil (jangan di-commit, berisi data donatur):
//   <out-dir>/seed.sql            INSERT untuk semua tabel, urut sesuai foreign key
//   <out-dir>/r2/<key>            berkas yang sudah dikonversi, path = key R2
//   <out-dir>/r2-manifest.json    daftar { key, contentType, size }
//   <out-dir>/report.json         ringkasan, peringatan, dan angka acuan verifikasi

import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import sharp from 'sharp';
import heicConvert from 'heic-convert';
import {
  parseArgs, readCsv, stableId, insertStatements, ensureDir, resolveFromRoot,
} from './lib.mjs';
import {
  PERIOD, ORGAN_CODES, ORGAN_ALIASES, CAMPAIGNS, DONATION_TYPE_CODES,
  DONOR_TYPE_CODES, CATEGORY_CODES, METHOD_CODES, LEGACY_REJECT_MARKER,
} from './ref2026-master.mjs';

const args = parseArgs(process.argv.slice(2), {
  'backup-dir': resolveFromRoot('backup-ramadan-2026'),
  'out-dir': resolveFromRoot('migration-out', 'ref2026'),
});
const backupDir = path.resolve(args['backup-dir']);
const outDir = path.resolve(args['out-dir']);

const MAX_IMAGE_EDGE = 1920;
const WEBP_QUALITY = 80;

const warnings = [];
const warn = (message) => warnings.push(message);

class ImportError extends Error {}
const fail = (message) => { throw new ImportError(message); };

// ── Konversi nilai lama ─────────────────────────────────────────────────────

function parseRupiah(raw, context) {
  const match = String(raw).trim().match(/^Rp\s*(\d{1,3}(?:\.\d{3})*)$/);
  if (!match) fail(`${context}: format nominal tidak dikenal "${raw}"`);
  return Number(match[1].replaceAll('.', ''));
}

/** "Kamis, 19/02/2026 08:44:02" → "2026-02-19 08:44:02" */
function parseLegacyDateTime(raw, context) {
  const match = String(raw).trim().match(/^[A-Za-z]+,\s+(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (!match) fail(`${context}: format tanggal tidak dikenal "${raw}"`);
  const [, day, month, year, hour, minute, second] = match;
  const check = new Date(Date.UTC(+year, +month - 1, +day, +hour, +minute, +second));
  if (check.getUTCDate() !== +day || check.getUTCMonth() !== +month - 1 || +hour > 23) {
    fail(`${context}: tanggal tidak valid "${raw}"`);
  }
  return `${year}-${month}-${day} ${hour}:${minute}:${second}`;
}

function parseIsoDate(raw, context) {
  const value = String(raw).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    fail(`${context}: tanggal tidak valid "${raw}"`);
  }
  return value;
}

/** "2026-03-03 01:40:02.156944+00" → "2026-03-03T01:40:02.156Z" */
function parseLegacyTimestamp(raw, context) {
  const date = new Date(String(raw).trim().replace(' ', 'T').replace(/\+00$/, 'Z'));
  if (Number.isNaN(date.getTime())) fail(`${context}: timestamp tidak valid "${raw}"`);
  return date.toISOString();
}

function mapCode(map, raw, label, context) {
  const value = String(raw ?? '').trim();
  if (value === '') return null;
  if (!(value in map)) fail(`${context}: ${label} tidak dikenal "${value}"`);
  return map[value];
}

function emptyToNull(raw) {
  const value = String(raw ?? '').trim();
  return value === '' ? null : value;
}

function splitLegacyUrls(raw) {
  return String(raw ?? '')
    .split('|||')
    .map(url => url.trim())
    .filter(url => url !== '' && url !== '-');
}

function leadingCount(text) {
  const match = text.match(/^\s*(\d+)/);
  return match ? Number(match[1]) : null;
}

// ── Master data ─────────────────────────────────────────────────────────────

const periodId = stableId('period', PERIOD.code);
const periodKeyPrefix = PERIOD.code.toLowerCase();

const organs = ORGAN_CODES.map(code => ({ id: stableId('organ', code), code, name: code, is_active: 1 }));
const organIdByCode = new Map(organs.map(organ => [organ.code, organ.id]));

function organId(raw, context, { required }) {
  const value = String(raw ?? '').trim();
  if (value === '') {
    if (required) fail(`${context}: organ kosong`);
    return null;
  }
  const code = ORGAN_ALIASES[value] ?? value;
  const id = organIdByCode.get(code);
  if (!id) fail(`${context}: organ tidak dikenal "${value}"`);
  return id;
}

const campaignByName = new Map();
for (const campaign of CAMPAIGNS) {
  campaignByName.set(campaign.name, {
    id: stableId(`campaign:${PERIOD.code}`, campaign.name),
    period_id: periodId,
    name: campaign.name,
    organ_id: organId(campaign.organ, `campaign "${campaign.name}"`, { required: true }),
    default_donation_type: mapCode(DONATION_TYPE_CODES, campaign.donationType, 'jenis donasi', `campaign "${campaign.name}"`),
    unique_code: campaign.uniqueCode,
    is_active: 1,
  });
}

// ── Baca backup ─────────────────────────────────────────────────────────────

const financeRows = readCsv(path.join(backupDir, 'finance_rows.csv'));
const eventRows = readCsv(path.join(backupDir, 'events_rows.csv'));
const partnershipRows = readCsv(path.join(backupDir, 'kemitraan_rows.csv'));
const targetRows = readCsv(path.join(backupDir, 'target_penghimpunan_rows.csv'));
const storageZip = new AdmZip(path.join(backupDir, 'BACKUP-STORAGE.zip'));

// Campaign yang dipakai di data tapi tidak ada di master: ambil organ dan
// jenis donasi yang paling sering dipakai pada transaksinya.
const unknownCampaignStats = new Map();
for (const row of financeRows) {
  const name = row.campaign.trim();
  if (name === '' || campaignByName.has(name)) continue;
  const stats = unknownCampaignStats.get(name) ?? { organs: {}, types: {} };
  stats.organs[row.pelaksana_program] = (stats.organs[row.pelaksana_program] ?? 0) + 1;
  stats.types[row.jenis_donasi] = (stats.types[row.jenis_donasi] ?? 0) + 1;
  unknownCampaignStats.set(name, stats);
}
const mostFrequent = (counts) => Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];
for (const [name, stats] of unknownCampaignStats) {
  const organ = mostFrequent(stats.organs);
  const donationType = mostFrequent(stats.types);
  warn(`Campaign "${name}" tidak ada di master; dibuat dengan organ ${organ} dan jenis donasi ${donationType}.`);
  campaignByName.set(name, {
    id: stableId(`campaign:${PERIOD.code}`, name),
    period_id: periodId,
    name,
    organ_id: organId(organ, `campaign "${name}"`, { required: true }),
    default_donation_type: mapCode(DONATION_TYPE_CODES, donationType, 'jenis donasi', `campaign "${name}"`),
    unique_code: null,
    is_active: 1,
  });
}

// Validator lama hanya tercatat namanya. Akun dibuat tanpa email; email
// dipetakan nanti saat Cloudflare Access dipasang.
const users = [];
const userIdByName = new Map();
for (const row of financeRows) {
  const name = row.nama_validator.trim();
  if (name === '' || name === LEGACY_REJECT_MARKER || userIdByName.has(name)) continue;
  const id = stableId('user', name);
  userIdByName.set(name, id);
  users.push({ id, email: null, display_name: name, role: 'validator', organ_id: null, is_active: 1 });
}

// ── Target pekanan ──────────────────────────────────────────────────────────

const periodTargets = targetRows
  .map(row => ({
    id: row.id,
    period_id: periodId,
    label: row.pekan.trim(),
    starts_on: parseIsoDate(row.start_date, `target ${row.pekan}`),
    ends_on: parseIsoDate(row.end_date, `target ${row.pekan}`),
    cumulative_target: Number(row.target_amount),
  }))
  .sort((a, b) => a.starts_on.localeCompare(b.starts_on));

for (const target of periodTargets) {
  if (!Number.isSafeInteger(target.cumulative_target)) fail(`target ${target.label}: nominal tidak valid`);
}

// ── Transaksi ───────────────────────────────────────────────────────────────

function legacyStatus(row) {
  const validator = row.nama_validator.trim();
  if (validator === LEGACY_REJECT_MARKER) return 'rejected';
  if (row.catatan.trim() !== '') return 'review';
  if (validator !== '') return 'validated';
  return 'pending';
}

const transactions = financeRows.map(row => {
  const context = `finance ${row.id}`;
  const status = legacyStatus(row);
  const validatorName = row.nama_validator.trim();
  const createdAt = parseLegacyTimestamp(row.created_at, context);
  const campaignName = row.campaign.trim();

  return {
    id: row.id,
    period_id: periodId,
    ft_number: row.ft_number.trim(),
    transacted_at: parseLegacyDateTime(row.date, context),
    donor_name: row.nama_donatur.trim(),
    description: row.keterangan.trim(),
    amount: parseRupiah(row.amount, context),
    source_organ_id: organId(row.organ, context, { required: true }),
    campaign_id: campaignName === '' ? null : campaignByName.get(campaignName).id,
    program_organ_id: organId(row.pelaksana_program, context, { required: false }),
    donation_type_code: mapCode(DONATION_TYPE_CODES, row.jenis_donasi, 'jenis donasi', context),
    donor_type: mapCode(DONOR_TYPE_CODES, row.tipe_donatur, 'tipe donatur', context),
    category: mapCode(CATEGORY_CODES, row.kategori, 'kategori', context),
    method: mapCode(METHOD_CODES, row.metode, 'metode', context),
    unique_code: emptyToNull(row.kode_unik),
    status,
    review_note: emptyToNull(row.catatan),
    validated_by: (status === 'validated' || status === 'review') ? userIdByName.get(validatorName) ?? null : null,
    validated_at: null,
    created_by: null,
    created_at: createdAt,
    updated_at: createdAt,
  };
});

// ── Event, kemitraan, dan berkasnya ────────────────────────────────────────

function sniffContentType(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (buffer.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (buffer.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('latin1');
    if (['heic', 'heix', 'mif1', 'msf1'].includes(brand)) return 'image/heic';
    return 'video/mp4';
  }
  return null;
}

const EXTENSION_BY_TYPE = {
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'video/mp4': 'mp4',
};

async function convertFile(buffer, context) {
  const sourceType = sniffContentType(buffer);
  if (!sourceType) fail(`${context}: jenis berkas tidak dikenali`);

  let image = null;
  if (sourceType === 'image/heic') {
    image = Buffer.from(await heicConvert({ buffer, format: 'JPEG', quality: 0.92 }));
  } else if (sourceType === 'image/jpeg' || sourceType === 'image/png') {
    image = buffer;
  } else if (sourceType === 'image/webp') {
    const { width = 0, height = 0 } = await sharp(buffer).metadata();
    if (Math.max(width, height) > MAX_IMAGE_EDGE) image = buffer;
  }

  if (image) {
    const output = await sharp(image)
      .rotate()
      .resize({ width: MAX_IMAGE_EDGE, height: MAX_IMAGE_EDGE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
    return { data: output, contentType: 'image/webp', sourceType };
  }
  return { data: buffer, contentType: sourceType, sourceType };
}

const zipEntryByPath = new Map(
  storageZip.getEntries().filter(entry => !entry.isDirectory).map(entry => [entry.entryName, entry]),
);

/** URL publik Supabase → path di dalam zip: "<project>/<bucket>/<file>". */
function zipPathForUrl(url) {
  const match = url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/);
  return match ? `${match[1]}/${match[2]}/${decodeURIComponent(match[3])}` : null;
}

const r2Objects = [];
const attachments = [];
const conversionCounts = {};

async function collectAttachments({ owner, ownerId, ownerColumn, kind, urls, createdAt }) {
  let sortOrder = 0;
  for (const url of new Set(urls)) {
    const context = `${owner} ${ownerId}`;
    const zipPath = zipPathForUrl(url);
    const entry = zipPath && zipEntryByPath.get(zipPath);
    if (!entry) {
      warn(`${context}: berkas tidak ada di backup storage, dilewati (${url})`);
      continue;
    }
    const source = entry.getData();
    if (source.length === 0) {
      warn(`${context}: berkas kosong di backup storage, dilewati (${zipPath})`);
      continue;
    }

    const { data, contentType, sourceType } = await convertFile(source, `${context} ${zipPath}`);
    const conversion = `${sourceType} → ${contentType}`;
    conversionCounts[conversion] = (conversionCounts[conversion] ?? 0) + 1;

    const id = stableId('attachment', `${ownerId}:${url}`);
    const key = `${periodKeyPrefix}/${owner}/${id}.${EXTENSION_BY_TYPE[contentType]}`;
    const filePath = path.join(outDir, 'r2', ...key.split('/'));
    ensureDir(path.dirname(filePath));
    fs.writeFileSync(filePath, data);
    r2Objects.push({ key, contentType, size: data.length, sourceSize: source.length });

    attachments.push({
      id,
      event_id: ownerColumn === 'event_id' ? ownerId : null,
      partnership_id: ownerColumn === 'partnership_id' ? ownerId : null,
      kind,
      r2_key: key,
      content_type: contentType,
      size_bytes: data.length,
      original_name: path.posix.basename(zipPath),
      sort_order: sortOrder++,
      created_by: null,
      created_at: createdAt,
    });
  }
}

fs.rmSync(path.join(outDir, 'r2'), { recursive: true, force: true });

const events = [];
for (const row of eventRows) {
  const context = `event ${row.id}`;
  const participants = row.peserta.trim();
  const event = {
    id: row.id,
    period_id: periodId,
    name: row.nama_event.trim(),
    location: row.lokasi.trim(),
    held_on: parseIsoDate(row.tanggal_pelaksanaan, context),
    participants,
    participant_count: leadingCount(participants),
    organ_id: organId(row.pelaksana_event, context, { required: true }),
    pic_name: row.pic_report.trim(),
    created_by: null,
    created_at: parseLegacyTimestamp(row.created_at, context),
  };
  events.push(event);
  await collectAttachments({
    owner: 'events', ownerId: event.id, ownerColumn: 'event_id', kind: 'documentation',
    urls: splitLegacyUrls(row.dokumentasi_urls), createdAt: event.created_at,
  });
}

const partnerships = [];
for (const row of partnershipRows) {
  const context = `kemitraan ${row.id}`;
  const partnership = {
    id: row.id,
    period_id: periodId,
    partner_name: row.nama_mitra.trim(),
    agreed_on: parseIsoDate(row.tanggal_kerjasama, context),
    organ_id: organId(row.pelaksana_event, context, { required: true }),
    pic_name: row.pic_report.trim(),
    created_by: null,
    created_at: parseLegacyTimestamp(row.created_at, context),
  };
  partnerships.push(partnership);
  await collectAttachments({
    owner: 'partnerships', ownerId: partnership.id, ownerColumn: 'partnership_id', kind: 'agreement',
    urls: splitLegacyUrls(row.pks_urls), createdAt: partnership.created_at,
  });
  await collectAttachments({
    owner: 'partnerships', ownerId: partnership.id, ownerColumn: 'partnership_id', kind: 'documentation',
    urls: splitLegacyUrls(row.dokumentasi_urls), createdAt: partnership.created_at,
  });
}

// ── Koreksi tanggal di luar periode ────────────────────────────────────────
// Parser upload lama membaca "03/01/2026" sebagai MM/DD, sehingga 1 Maret
// tersimpan sebagai 3 Januari. Tanggal di luar periode yang jatuh di dalam
// periode setelah hari dan bulannya ditukar dikoreksi; sisanya hanya dilaporkan.

const inPeriod = (date) => date >= PERIOD.startsOn && date <= PERIOD.endsOn;
const dateCorrections = [];

function correctSwappedDate(entity, id, date) {
  if (inPeriod(date)) return date;
  const [year, month, day] = date.split('-');
  const swapped = `${year}-${day}-${month}`;
  if (Number(day) <= 12 && inPeriod(swapped)) {
    dateCorrections.push({ entity, id, from: date, to: swapped });
    return swapped;
  }
  warn(`${entity} ${id}: tanggal ${date} di luar periode dan tidak bisa dikoreksi otomatis`);
  return date;
}

for (const t of transactions) {
  const [date, time] = t.transacted_at.split(' ');
  t.transacted_at = `${correctSwappedDate('transaksi', t.id, date)} ${time}`;
}
for (const e of events) e.held_on = correctSwappedDate('event', e.id, e.held_on);
for (const p of partnerships) p.agreed_on = correctSwappedDate('kemitraan', p.id, p.agreed_on);

// ── Tulis hasil ─────────────────────────────────────────────────────────────

const period = {
  id: periodId,
  code: PERIOD.code,
  name: PERIOD.name,
  starts_on: PERIOD.startsOn,
  ends_on: PERIOD.endsOn,
  target_amount: PERIOD.targetAmount,
  timezone: PERIOD.timezone,
  is_active: PERIOD.isActive ? 1 : 0,
};

const statements = [
  `-- Seed hasil impor backup ${PERIOD.code}. Dibuat oleh scripts/legacy-import/import-legacy.mjs.`,
  `-- Berisi data pribadi donatur: jangan di-commit.`,
  ...insertStatements('periods', [period]),
  ...insertStatements('period_targets', periodTargets),
  ...insertStatements('organs', organs),
  ...insertStatements('campaigns', [...campaignByName.values()]),
  ...insertStatements('users', users),
  ...insertStatements('transactions', transactions),
  ...insertStatements('events', events),
  ...insertStatements('partnerships', partnerships),
  ...insertStatements('attachments', attachments),
];

ensureDir(outDir);
fs.writeFileSync(path.join(outDir, 'seed.sql'), `${statements.join('\n\n')}\n`);
fs.writeFileSync(path.join(outDir, 'r2-manifest.json'), `${JSON.stringify(r2Objects, null, 2)}\n`);

const sum = (rows) => rows.reduce((total, row) => total + row.amount, 0);
const statusCounts = Object.fromEntries(
  ['pending', 'review', 'validated', 'rejected'].map(status => [status, transactions.filter(t => t.status === status).length]),
);
const report = {
  period: PERIOD.code,
  counts: {
    organs: organs.length,
    campaigns: campaignByName.size,
    users: users.length,
    periodTargets: periodTargets.length,
    transactions: transactions.length,
    events: events.length,
    partnerships: partnerships.length,
    attachments: attachments.length,
  },
  transactions: {
    status: statusCounts,
    validatedAmount: sum(transactions.filter(t => t.status === 'validated')),
    totalAmount: sum(transactions),
    firstAt: transactions.map(t => t.transacted_at).sort()[0],
    lastAt: transactions.map(t => t.transacted_at).sort().at(-1),
  },
  files: {
    conversions: conversionCounts,
    sourceBytes: r2Objects.reduce((total, o) => total + o.sourceSize, 0),
    outputBytes: r2Objects.reduce((total, o) => total + o.size, 0),
  },
  dateCorrections,
  warnings,
};
fs.writeFileSync(path.join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);

console.log(`Selesai. Hasil di ${outDir}`);
console.log(JSON.stringify({
  ...report,
  dateCorrections: `${dateCorrections.length} tanggal dikoreksi (lihat report.json)`,
  warnings: `${warnings.length} peringatan (lihat report.json)`,
}, null, 2));

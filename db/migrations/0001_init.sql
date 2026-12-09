-- Skema awal Sistem Monitoring (Cloudflare D1 / SQLite).
--
-- Konvensi:
--   * id: TEXT UUID.
--   * Tanggal saja: TEXT 'YYYY-MM-DD'.
--   * Waktu transaksi bank: TEXT 'YYYY-MM-DD HH:MM:SS' dalam zona waktu periode
--     (periods.timezone), karena mutasi rekening dicatat dalam jam lokal.
--   * Timestamp sistem: TEXT ISO 8601 UTC ('...Z').
--   * Nominal: INTEGER rupiah.
--   * Nilai pilihan tetap disimpan sebagai kode huruf kecil; label tampil ada di UI.

-- Satu baris per kampanye (mis. REF 2026, REF 2027).
CREATE TABLE periods (
  id            TEXT PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  starts_on     TEXT NOT NULL,
  ends_on       TEXT NOT NULL,
  target_amount INTEGER NOT NULL CHECK (target_amount >= 0),
  timezone      TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  is_active     INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0, 1)),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (ends_on >= starts_on)
);

-- Hanya boleh ada satu periode aktif.
CREATE UNIQUE INDEX periods_single_active ON periods (is_active) WHERE is_active = 1;

-- Target kumulatif per pekan dalam satu periode.
-- Persentase tidak disimpan: dihitung dari cumulative_target / periods.target_amount.
CREATE TABLE period_targets (
  id                TEXT PRIMARY KEY,
  period_id         TEXT NOT NULL REFERENCES periods (id) ON DELETE CASCADE,
  label             TEXT NOT NULL,
  starts_on         TEXT NOT NULL,
  ends_on           TEXT NOT NULL,
  cumulative_target INTEGER NOT NULL CHECK (cumulative_target >= 0),
  UNIQUE (period_id, label),
  CHECK (ends_on >= starts_on)
);

CREATE INDEX period_targets_period ON period_targets (period_id, starts_on);

-- Organ / lembaga pelaksana. Berlaku lintas periode.
CREATE TABLE organs (
  id         TEXT PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE donation_types (
  code  TEXT PRIMARY KEY,
  label TEXT NOT NULL UNIQUE
);

INSERT INTO donation_types (code, label) VALUES
  ('wakaf', 'Wakaf'),
  ('infak_umum', 'Infak Umum'),
  ('infak_tematik', 'Infak Tematik'),
  ('infak_alumni', 'Infak Alumni'),
  ('infak_karyawan', 'Infak Karyawan'),
  ('zakat_umum', 'Zakat Umum'),
  ('zakat_alumni', 'Zakat Alumni'),
  ('zakat_karyawan', 'Zakat Karyawan'),
  ('zakat_fitrah', 'Zakat Fitrah');

-- Program donasi di dalam satu periode. unique_code = 2 digit terakhir nominal
-- yang dipakai auto-tagging saat upload rekening koran.
CREATE TABLE campaigns (
  id                    TEXT PRIMARY KEY,
  period_id             TEXT NOT NULL REFERENCES periods (id) ON DELETE CASCADE,
  name                  TEXT NOT NULL,
  organ_id              TEXT NOT NULL REFERENCES organs (id),
  default_donation_type TEXT NOT NULL REFERENCES donation_types (code),
  unique_code           TEXT CHECK (unique_code IS NULL OR (length(unique_code) = 2 AND unique_code GLOB '[0-9][0-9]')),
  is_active             INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (period_id, name)
);

CREATE UNIQUE INDEX campaigns_unique_code ON campaigns (period_id, unique_code) WHERE unique_code IS NOT NULL;
CREATE INDEX campaigns_organ ON campaigns (organ_id);
CREATE INDEX campaigns_default_donation_type ON campaigns (default_donation_type);

-- Pengguna aplikasi. Login lewat Cloudflare Access; email dicocokkan ke sini.
-- Email boleh kosong untuk akun hasil migrasi yang belum dipetakan.
CREATE TABLE users (
  id           TEXT PRIMARY KEY,
  email        TEXT UNIQUE CHECK (email IS NULL OR email = lower(email)),
  display_name TEXT NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('admin', 'validator', 'finance', 'viewer')),
  organ_id     TEXT REFERENCES organs (id),
  is_active    INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- Viewer hanya melihat data organnya sendiri.
  CHECK (role <> 'viewer' OR organ_id IS NOT NULL)
);

CREATE INDEX users_organ ON users (organ_id);

-- Mutasi rekening / donasi masuk.
CREATE TABLE transactions (
  id                 TEXT PRIMARY KEY,
  period_id          TEXT NOT NULL REFERENCES periods (id),
  ft_number          TEXT NOT NULL UNIQUE,
  transacted_at      TEXT NOT NULL,
  donor_name         TEXT NOT NULL DEFAULT '',
  description        TEXT NOT NULL DEFAULT '',
  amount             INTEGER NOT NULL CHECK (amount >= 0),
  -- Organ PIC finance yang mengunggah rekening koran.
  source_organ_id    TEXT NOT NULL REFERENCES organs (id),
  -- Hasil tagging (otomatis saat upload, dikoreksi validator).
  campaign_id        TEXT REFERENCES campaigns (id),
  program_organ_id   TEXT REFERENCES organs (id),
  donation_type_code TEXT REFERENCES donation_types (code),
  donor_type         TEXT CHECK (donor_type IN ('individu', 'corporate')),
  category           TEXT CHECK (category IN ('uang', 'barang')),
  method             TEXT CHECK (method IN ('transfer', 'tunai')),
  unique_code        TEXT,
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'review', 'validated', 'rejected')),
  review_note        TEXT,
  validated_by       TEXT REFERENCES users (id),
  validated_at       TEXT,
  created_by         TEXT REFERENCES users (id),
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  -- Format 'YYYY-MM-DD HH:MM:SS' dan tanggalnya valid. Tidak pakai GLOB karena D1
  -- membatasi pola LIKE/GLOB maksimal 50 byte.
  CHECK (datetime(transacted_at) IS transacted_at),
  -- Data tervalidasi wajib lengkap tag-nya dan jelas siapa validatornya.
  CHECK (status <> 'validated' OR (
    campaign_id IS NOT NULL AND program_organ_id IS NOT NULL AND donation_type_code IS NOT NULL
    AND donor_type IS NOT NULL AND category IS NOT NULL AND method IS NOT NULL
    AND validated_by IS NOT NULL
  )),
  CHECK (status <> 'review' OR review_note IS NOT NULL)
);

-- Query utama dashboard: per periode + status, rentang waktu.
CREATE INDEX transactions_period_status_time ON transactions (period_id, status, transacted_at);
CREATE INDEX transactions_campaign ON transactions (campaign_id);
CREATE INDEX transactions_program_organ ON transactions (program_organ_id);
CREATE INDEX transactions_source_organ ON transactions (source_organ_id);
CREATE INDEX transactions_donation_type ON transactions (donation_type_code);
CREATE INDEX transactions_validated_by ON transactions (validated_by);
CREATE INDEX transactions_created_by ON transactions (created_by);

CREATE TABLE events (
  id                TEXT PRIMARY KEY,
  period_id         TEXT NOT NULL REFERENCES periods (id),
  name              TEXT NOT NULL,
  location          TEXT NOT NULL,
  held_on           TEXT NOT NULL,
  -- Teks bebas seperti yang diisi pelapor; participant_count hanya terisi
  -- bila teksnya diawali angka.
  participants      TEXT NOT NULL,
  participant_count INTEGER CHECK (participant_count IS NULL OR participant_count >= 0),
  organ_id          TEXT NOT NULL REFERENCES organs (id),
  pic_name          TEXT NOT NULL,
  created_by        TEXT REFERENCES users (id),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX events_period_held ON events (period_id, held_on);
CREATE INDEX events_organ ON events (organ_id);
CREATE INDEX events_created_by ON events (created_by);

CREATE TABLE partnerships (
  id           TEXT PRIMARY KEY,
  period_id    TEXT NOT NULL REFERENCES periods (id),
  partner_name TEXT NOT NULL,
  agreed_on    TEXT NOT NULL,
  organ_id     TEXT NOT NULL REFERENCES organs (id),
  pic_name     TEXT NOT NULL,
  created_by   TEXT REFERENCES users (id),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX partnerships_period_agreed ON partnerships (period_id, agreed_on);
CREATE INDEX partnerships_organ ON partnerships (organ_id);
CREATE INDEX partnerships_created_by ON partnerships (created_by);

-- Berkas di R2. Tepat satu pemilik: event atau kemitraan.
CREATE TABLE attachments (
  id             TEXT PRIMARY KEY,
  event_id       TEXT REFERENCES events (id) ON DELETE CASCADE,
  partnership_id TEXT REFERENCES partnerships (id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('documentation', 'agreement')),
  r2_key         TEXT NOT NULL UNIQUE,
  content_type   TEXT NOT NULL,
  size_bytes     INTEGER NOT NULL CHECK (size_bytes >= 0),
  original_name  TEXT,
  sort_order     INTEGER NOT NULL DEFAULT 0,
  created_by     TEXT REFERENCES users (id),
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK ((event_id IS NULL) <> (partnership_id IS NULL)),
  -- Dokumen PKS hanya milik kemitraan.
  CHECK (kind <> 'agreement' OR partnership_id IS NOT NULL)
);

CREATE INDEX attachments_event ON attachments (event_id, sort_order);
CREATE INDEX attachments_partnership ON attachments (partnership_id, kind, sort_order);
CREATE INDEX attachments_created_by ON attachments (created_by);

-- Jejak perubahan data keuangan dan master data.
CREATE TABLE audit_log (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users (id),
  action      TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  details     TEXT CHECK (details IS NULL OR json_valid(details)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX audit_log_entity ON audit_log (entity_type, entity_id, created_at);
CREATE INDEX audit_log_user ON audit_log (user_id, created_at);

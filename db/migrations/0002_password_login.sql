-- Login dengan email dan kata sandi, menggantikan kode email dari Cloudflare Access.

-- Hash berformat 'pbkdf2-sha256$<iterasi>$<salt base64>$<hash base64>'. NULL = belum punya kata sandi.
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN password_changed_at TEXT;
-- 1 = kata sandi sementara dari admin; wajib diganti saat login berikutnya.
ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1));

-- Sesi login. Yang disimpan hanya SHA-256 dari token di cookie, jadi isi tabel ini
-- tidak bisa dipakai untuk masuk kalau sampai bocor.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  user_agent   TEXT
);

CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expires ON sessions (expires_at);

-- Percobaan login yang gagal, untuk membatasi tebak-tebakan kata sandi.
-- key berbentuk 'email:<email>' atau 'ip:<alamat>'.
CREATE TABLE login_failures (
  id           TEXT PRIMARY KEY,
  key          TEXT NOT NULL,
  attempted_at TEXT NOT NULL
);

CREATE INDEX login_failures_key_time ON login_failures (key, attempted_at);

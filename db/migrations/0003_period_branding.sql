-- Logo dan favicon per periode, supaya tiap tahun acara bisa memakai identitasnya sendiri.
-- Isinya kunci objek R2 (branding/<periode>/...), atau 'asset:<path>' untuk berkas bawaan aplikasi.
ALTER TABLE periods ADD COLUMN logo_key TEXT;
ALTER TABLE periods ADD COLUMN favicon_key TEXT;

-- Periode 2026 tetap memakai logo dan favicon yang selama ini tertanam di aplikasi.
UPDATE periods SET logo_key = 'asset:/ref-logo.webp', favicon_key = 'asset:/favicon.ico' WHERE code = 'REF2026';

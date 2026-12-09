# Impor data lama REF 2026

Mengubah backup Supabase (`backup-ramadan-2026/`) ke skema D1 baru di [`db/migrations/`](../../db/migrations/) dan menyiapkan berkas untuk R2.

```powershell
npm run legacy:import
npm run legacy:verify
```

Hasil ada di `migration-out/ref2026/` (di-ignore git karena berisi data donatur):

| Berkas | Isi |
|---|---|
| `seed.sql` | INSERT untuk semua tabel, urut sesuai foreign key, tiap statement < 100 KB (batas D1) |
| `r2/<key>` | Berkas siap unggah; path di bawah `r2/` sama dengan key R2 |
| `r2-manifest.json` | Daftar `{ key, contentType, size }` untuk diunggah |
| `report.json` | Jumlah baris, total acuan, koreksi tanggal, peringatan |

## Yang dilakukan impor

- Nominal `"Rp 50.024"` jadi `50024` (INTEGER). Tanggal `"Kamis, 19/02/2026 08:44:02"` jadi `2026-02-19 08:44:02` (WIB).
- Status diambil dari aturan lama: `__DITOLAK__` → `rejected`, ada catatan → `review`, ada validator → `validated`, sisanya `pending`.
- Validator lama dibuat sebagai akun `validator` tanpa email. Email diisi nanti saat Cloudflare Access dipasang.
- Tanggal di luar periode dikoreksi dengan menukar hari dan bulan, hanya bila hasilnya jatuh di dalam periode. Upload lama membaca `03/01/2026` sebagai 3 Januari padahal maksudnya 1 Maret. Setiap koreksi tercatat di `report.json`.
- Jenis berkas dideteksi dari isinya (bukan dari ekstensi `.blob`). JPEG, PNG, dan HEIC dikonversi ke WebP maksimal 1920 px dengan kualitas 80.
- ID lama dipertahankan. ID baru (organ, campaign, lampiran) dibuat deterministik, jadi impor ulang menghasilkan ID dan key R2 yang sama.

## Pemeriksaan di `legacy:verify`

Skema dan seed dimuat ke SQLite (mesin yang sama dengan D1), lalu dicocokkan dengan perhitungan dashboard lama langsung dari CSV: breakdown status, total tervalidasi, total barang, donatur unik, total per campaign dan per organ, integritas foreign key, kecocokan berkas R2, serta constraint yang harus menolak data tidak valid.

Master data periode, organ, dan campaign REF 2026 ada di [`ref2026-master.mjs`](ref2026-master.mjs).

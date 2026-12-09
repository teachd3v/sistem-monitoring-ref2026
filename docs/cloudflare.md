# Menjalankan di Cloudflare

Aplikasi sudah dipindah dari Vercel + Supabase ke Cloudflare:

| Bagian | Dulu | Sekarang |
| --- | --- | --- |
| Runtime | Next.js di Vercel | [vinext](https://github.com/cloudflare/vinext) (Next.js API di atas Vite) di Cloudflare Workers |
| Database | Supabase Postgres | D1 (`DB`), skema di `db/migrations/` |
| File | Supabase Storage | R2 (`FILES`), dilayani lewat `/api/files/...` di balik login |
| Login | Username/password bersama | Email + kata sandi per orang (`/login`) + peran di tabel `users` |
| Konfigurasi | `.env` | `cloudflare.config.ts` (CLI `cf`) |

Paket `next` tidak dipasang: import `next/link`, `next/navigation`, dan `next/font` disediakan vinext
(tipe lewat `vinext-env.d.ts`). Tailwind CSS 4 dipasang sebagai plugin Vite.

## Halaman

| Path | Untuk | Isi |
| --- | --- | --- |
| `/` | semua | Menu sesuai peran |
| `/dashboard` | semua | Capaian vs target, harian, per campaign/organ, status per organ sumber, donatur terbesar, event & kemitraan, unduh Excel, cetak/PDF |
| `/validasi` | semua (aksi untuk validator & admin) | Daftar transaksi per status; dialog Periksa untuk validasi, edit data mutasi, tandai perlu dicek, tolak; batalkan penolakan; buka ulang (admin) |
| `/upload` | admin, finance | Upload rekening koran CSV/XLSX: pratinjau, tebakan campaign otomatis, deteksi duplikat, lalu catat |
| `/event`, `/kemitraan` | semua kecuali validator | Lapor event/kemitraan dengan lampiran; foto diperkecil jadi WebP di browser |
| `/pengguna` | admin | Tambah pengguna, ubah nama/email/peran/organ, nonaktifkan atau aktifkan lagi. Admin tidak bisa mengubah peran, email, atau status akunnya sendiri |
| `/periode` | admin | Tambah periode, ubah nama/tanggal/target, upload logo dan favicon per periode. Kelola campaign (tambah, ubah, nonaktifkan, salin dari periode lain) dan target mingguan (isi otomatis per pekan). Jadikan periode aktif (wajib punya campaign aktif; periode lama otomatis tidak aktif, datanya tetap ada) (diolah jadi WebP/PNG lewat Images binding, disimpan di R2 `branding/`). Logo & favicon periode aktif tampil di header, halaman login, dan tab browser; dashboard menampilkan logo periode yang dipilih |
| `/login`, `/akun` | semua | Login dengan email dan kata sandi; ganti kata sandi sendiri |

File CSV/XLSX dibaca di browser (`read-excel-file`, `csv-parse`) lalu dikirim sebagai JSON;
server yang memvalidasi, menebak campaign, dan menyimpan. Ekspor Excel dibuat di browser
(`write-excel-file`) dari `/api/export`.

## Dev lokal

Butuh Node.js 22.18+.

```sh
npm install
npm run dev                 # http://localhost:3001
```

Di terminal lain, isi D1 & R2 lokal (dev server harus jalan):

```sh
npm run db:local:migrate
npm run legacy:import       # sekali saja; butuh folder backup-ramadan-2026/
npm run db:local:seed
npm run db:local:user -- dev.admin@example.test admin - "Admin Lokal"
```

Login lokal memakai email di `.dev.vars` (tidak di-commit):

```
DEV_AUTH_EMAIL=dev.admin@example.test
```

Ganti email lalu restart `npm run dev` untuk mencoba peran lain, misalnya viewer:
`npm run db:local:user -- viewer@example.test viewer SMART "Viewer SMART"`.
Bypass ini hanya aktif saat `vite dev`; build produksi selalu mewajibkan login dengan kata sandi.
Untuk mencoba halaman `/login` di lokal, kosongkan `DEV_AUTH_EMAIL` lalu restart `npm run dev`.

Data lokal tersimpan di `.cloudflare/state/` (di-ignore git). Untuk mulai ulang:
`npm run db:local:reset`, lalu migrate & seed lagi.

## Tes

```sh
npm test          # vitest
npm run lint      # eslint: typescript-eslint, react-hooks, jsx-a11y
npm run typecheck # buat tipe binding dari cloudflare.config.ts, lalu tsc
npm run build
```

Tes memakai data contoh fiktif di `tests/support/fixture.ts` dan D1 tiruan di atas `node:sqlite`,
jadi tidak butuh backup maupun akun Cloudflare.

GitHub Actions (`.github/workflows/ci.yml`) menjalankan lint, typecheck, dan tes di setiap pull
request dan push ke `main`, memakai Node 24.

## Struktur server

```
src/server/
  auth/          hash kata sandi, token & cookie sesi, peran & izin
  repositories/  query SQL ke D1 (tanpa logika bisnis)
  services/      aturan bisnis: dashboard, validasi & edit transaksi, upload rekening koran,
                 laporan event/kemitraan, ekspor, cek akses per organ
  import/        parser tanggal & nominal rekening koran, tebakan campaign (auto-tag)
  files.ts       cek jenis berkas dari isinya (bukan dari nama), batas ukuran
  http.ts        pembungkus route handler: auth, CSRF, format error
  input.ts       validasi query & body
src/app/api/     route handler tipis yang memanggil service
```

Aturan akses:

| Peran | Lihat data | Upload rekening | Validasi, edit, tolak, batalkan tolak | Buka ulang tervalidasi | Lapor event/kemitraan |
| --- | --- | --- | --- | --- | --- |
| admin | semua organ | ya | ya | ya | semua organ |
| validator | semua organ | tidak | ya | tidak | tidak |
| finance | semua organ | ya, organnya sendiri bila terikat organ | tidak | tidak | semua organ |
| viewer | hanya organnya | tidak | tidak | tidak | hanya organnya |

## API

Semua endpoint butuh login. Error selalu berbentuk
`{ "error": { "code", "message", "fields"? } }`.

| Method | Path | Keterangan |
| --- | --- | --- |
| GET | `/api/me` | Pengguna yang login beserta daftar izinnya |
| GET | `/api/reference?period=` | Periode, organ, campaign, jenis donasi |
| GET | `/api/dashboard?period=&from=&to=&campaign=&organ=` | Ringkasan, status, target pekanan, harian, per campaign/organ, top donatur |
| GET | `/api/transactions?period=&status=&q=&from=&to=&campaign=&organ=&page=&pageSize=` | Daftar transaksi (maks. 100 per halaman) |
| POST | `/api/transactions/:id/validate` | `{ updatedAt, campaignId, donorType, category, method, programOrganId?, donationTypeCode? }` |
| POST | `/api/transactions/:id/review` | `{ updatedAt, note }` |
| POST | `/api/transactions/:id/reject` | `{ updatedAt, reason? }` |
| POST | `/api/transactions/:id/reopen` | `{ updatedAt, reason? }`. Ditolak → menunggu: validator. Tervalidasi → menunggu: admin, alasan wajib |
| POST | `/api/transactions/:id/edit` | `{ updatedAt, transactedAt, donorName, description, amount }`, hanya status menunggu/perlu dicek |
| POST | `/api/transactions/import` | `{ sourceOrganId, rows: [{ line, date, description, amount, ftNumber }], dateOrder?, fileName?, dryRun? }`, maks. 1.000 baris. Satu baris salah = seluruh file ditolak (422 berisi daftar kesalahan) |
| GET | `/api/events`, `/api/partnerships` | Daftar beserta lampiran |
| POST | `/api/events`, `/api/partnerships` | `multipart/form-data`; berkas di isian `documentation` (dan `agreement` untuk kemitraan), maks. 10 berkas × 10 MB, total 40 MB |
| GET | `/api/export?period=` | Semua transaksi, event, kemitraan satu periode (sesuai akses) |
| GET | `/api/files/<key>` | Berkas dari R2 |
| GET | `/api/users` | Semua pengguna (admin) |
| POST | `/api/users` | `{ displayName, email, role, organId? }` (admin). Organ wajib untuk viewer, opsional untuk finance, diabaikan untuk admin/validator |
| POST | `/api/users/:id` | `{ version, displayName, email, role, organId?, isActive }` (admin). `version` dari daftar; kalau sudah berubah, `409 conflict` |

`period` kosong berarti periode aktif. `updatedAt` adalah nilai yang terakhir dilihat pengguna;
kalau transaksi sudah diubah orang lain, respons `409 conflict` dan data tidak ditimpa.
POST wajib berasal dari origin aplikasi sendiri dengan `Content-Type` JSON atau multipart.

## Deploy

Produksi berjalan di Worker `monitoring-ref` (workers.dev), D1 `monitoring-ref`, dan R2
`monitoring-ref-files`, semuanya di region APAC. ID D1 tercantum di `cloudflare.config.ts`
dan hanya dipakai saat deploy; `vite dev` tetap memakai database lokal.

Deploy ulang (setelah `npx cf auth login`):

```sh
npm run deploy
```

## Login

- Setiap orang login di `/login` dengan email dan kata sandinya sendiri. Kata sandi di-hash
  PBKDF2-SHA256 (jumlah iterasi tersimpan di hash, jadi bisa dinaikkan tanpa memutus login lama).
- Sesi: token acak di cookie `__Host-monitoring_sesi` (HttpOnly, Secure, SameSite=Strict), berlaku
  30 hari dan diperpanjang selama dipakai. D1 hanya menyimpan SHA-256 token di tabel `sessions`.
- Salah 5 kali per email atau 20 kali per IP dalam 15 menit: login dikunci sampai jendela itu lewat.
- Admin membuat kata sandi sementara di `/pengguna` → Ubah (tampil sekali). Pengguna wajib
  menggantinya saat login pertama. Kata sandi sendiri diganti di `/akun`.
- Lupa kata sandi: minta admin membuat kata sandi sementara baru.
- Sesi dicabut saat logout, ganti kata sandi, reset oleh admin, akun dinonaktifkan, atau email diubah.

Pengguna sehari-hari dikelola admin di halaman `/pengguna`. Lewat skrip, untuk admin pertama atau
kalau tidak ada admin yang bisa login:

```sh
node scripts/db/remote.mjs users <DATABASE_ID>
node scripts/db/remote.mjs user <DATABASE_ID> <email> <admin|validator|finance|viewer> [kode-organ|-] [nama]
node scripts/db/remote.mjs password <DATABASE_ID> <email>   # cetak kata sandi sementara sekali
```

Menyiapkan dari nol untuk akun lain:

1. `npx cf d1 create --name monitoring-ref --primary-location-hint apac` dan
   `npx cf r2 buckets create --name monitoring-ref-files --location-hint apac`; ganti ID D1 di config.
2. `npx cf d1 migrations apply <DATABASE_ID> --dir db/migrations`
3. `node scripts/db/remote.mjs seed <DATABASE_ID>` lalu `node scripts/db/remote.mjs upload monitoring-ref-files`
4. `npm run deploy`, daftarkan admin dengan `user`, lalu buat kata sandinya dengan `password`.

Catatan D1: satu statement maksimal 100 KB, dan pola `LIKE`/`GLOB` maksimal 50 byte
(itu sebabnya pencarian dibatasi 40 karakter).

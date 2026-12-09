# Menjalankan di Cloudflare

Aplikasi sudah dipindah dari Vercel + Supabase ke Cloudflare:

| Bagian | Dulu | Sekarang |
| --- | --- | --- |
| Runtime | Next.js di Vercel | [vinext](https://github.com/cloudflare/vinext) (Next.js API di atas Vite) di Cloudflare Workers |
| Database | Supabase Postgres | D1 (`DB`), skema di `db/migrations/` |
| File | Supabase Storage | R2 (`FILES`), dilayani lewat `/api/files/...` di balik login |
| Login | Username/password bersama | Cloudflare Access (email) + peran di tabel `users` |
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
Bypass ini hanya aktif saat `vite dev`; build produksi selalu mewajibkan token Cloudflare Access.

Data lokal tersimpan di `.cloudflare/state/` (di-ignore git). Untuk mulai ulang:
`npm run db:local:reset`, lalu migrate & seed lagi.

## Tes

```sh
npm test          # vitest
npm run lint      # eslint: typescript-eslint, react-hooks, jsx-a11y
npx tsc --noEmit
npm run build
```

Tes memakai data contoh fiktif di `tests/support/fixture.ts` dan D1 tiruan di atas `node:sqlite`,
jadi tidak butuh backup maupun akun Cloudflare.

## Struktur server

```
src/server/
  auth/          verifikasi JWT Cloudflare Access, pencocokan user, peran & izin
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

`period` kosong berarti periode aktif. `updatedAt` adalah nilai yang terakhir dilihat pengguna;
kalau transaksi sudah diubah orang lain, respons `409 conflict` dan data tidak ditimpa.
POST wajib berasal dari origin aplikasi sendiri dengan `Content-Type` JSON atau multipart.

## Deploy (belum dijalankan)

1. `npx cf auth login`
2. Buat database dan bucket, lalu isi `id` D1 di `cloudflare.config.ts`.
3. `npx cf d1 migrations apply <DATABASE_ID> --dir db/migrations`
4. Impor seed dan upload berkas R2 dari `migration-out/ref2026/`.
5. Buat aplikasi Cloudflare Access untuk domain Worker, catat team domain dan AUD tag.
6. `ACCESS_TEAM_DOMAIN=https://<tim>.cloudflareaccess.com ACCESS_AUD=<aud> npm run deploy`
7. Daftarkan email pengguna di tabel `users`.

Catatan D1: satu statement maksimal 100 KB, dan pola `LIKE`/`GLOB` maksimal 50 byte
(itu sebabnya pencarian dibatasi 40 karakter).

---
name: app-quality-standard
description: >-
  Gunakan skill ini saat merancang fitur baru, menyusun arsitektur atau skema database,
  mereview kode, mengaudit keamanan dan performa, memperbaiki UI/UX & aksesibilitas,
  atau mengecek kesiapan aplikasi web/mobile sebelum rilis (deploy) ke produksi.
---

# Standards & Guidelines for Production-Ready Applications

Panduan standar kualitas aplikasi siap produksi untuk memastikan setiap kode yang dihasilkan memenuhi praktik terbaik di sisi UI/UX, arsitektur, performa, keamanan, dan kesiapan rilis.

## 1. Standar UI/UX & Aksesibilitas (Accessibility)

* **Alur Pengguna & Hierarki Visual:**
  * Sediakan alur navigasi intuitif dengan kedalaman maksimal 3 langkah untuk aksi utama.
  * Gunakan sistem spasi berbasis kelipatan `4px`/`8px` (mis. `4px`, `8px`, `16px`, `24px`, `32px`) secara konsisten di seluruh elemen antarmuka.
  * Terapkan skala tipografi terstruktur untuk membedakan judul, sub-judul, dan teks isi.
* **Responsivitas Multi-Perangkat:**
  * **Layar Seluler (Mobile):** Breakpoint `< 768px`. Layout satu kolom, navigasi ringkas / bottom bar.
  * **Layar Tablet:** Breakpoint `768px – 1024px`. Grid adaptif 2–3 kolom.
  * **Layar Desktop:** Breakpoint `> 1024px`. Layout multi-kolom dengan batas lebar maksimal kontainer (`max-width`).
* **Aksesibilitas (WCAG 2.1 AA):**
  * Pastikan rasio kontras warna teks terhadap latar belakang minimal `4.5:1` untuk teks normal dan `3:1` untuk teks besar.
  * Sediakan atribut `alt` yang deskriptif pada setiap elemen gambar non-dekoratif.
  * Pastikan seluruh elemen interaktif (tombol, link, form) dapat diakses sepenuhnya via keyboard (navigasi `Tab` & state `:focus` visual yang jelas).
  * Ukuran area sentuh (*touch target size*) pada layar seluler minimal `44 x 44` piksel.
* **Kelengkapan 4 Feedback States:**
  * **Loading State:** Wajib menampilkan indikator muat (skeleton screen atau spinner) jika proses asynchronous memakan waktu `> 300ms`.
  * **Success State:** Memberikan konfirmasi visual yang jelas setelah aksi berhasil dilakukan (mis. toast notification, banner sukses).
  * **Error State:** Menampilkan pesan kesalahan yang spesifik, ramah pengguna, dan menyediakan opsi pemulihan (bukan pesan error teknis mentah).
  * **Empty State:** Menyediakan panduan visual dan tombol aksi pertama (*Call to Action*) saat data dalam keadaan kosong.

## 2. Standar Arsitektur, Database & Kebersihan Kode

* **Pemisahan Tanggung Jawab (Separation of Concerns):**
  * Terapkan pemisahan lapisan yang tegas: Lapisan Antarmuka (UI/Presentation), Lapisan Logika Bisnis (Services/Use Cases), dan Lapisan Akses Data (Repositories/Models).
  * Dilarang mencampur logika kueri database langsung di dalam komponen UI atau router utama.
* **Desain Database:**
  * Terapkan normalisasi database minimal **3NF (Third Normal Form)** untuk meminimalkan redundansi data, kecuali ada kebutuhan denormalisasi demi performa yang teranalisis.
  * Penamaan tabel dan kolom menggunakan format `snake_case` yang konsisten (mis. `user_profiles`, `created_at`).
  * Wajib menambahkan indeks (`INDEX`) pada kolom Foreign Key dan kolom yang sering digunakan dalam klausa `WHERE`, `JOIN`, serta `ORDER BY`.
* **Kebersihan Kode (Clean Code):**
  * Gunakan penamaan variabel dan fungsi yang eksplisit dan deskriptif (hindari singkatan ambigu seperti `fn(d)` → gunakan `formatDate(date)`).
  * Hapus seluruh kode yang tidak digunakan (*dead code*), komentar usang, serta perintah debug seperti `console.log` sebelum commit.
  * Pastikan proyek dilengkapi file `.env.example` yang mencantumkan daftar seluruh variabel lingkungan (*environment variables*) tanpa menyertakan nilai rahasianya.

## 3. Standar Performa & Efisiensi

* **Optimasi Aset & Media:**
  * Seluruh gambar wajib dikompresi dan dikonversi ke format modern seperti `WebP` atau `AVIF` sebelum disajikan.
  * Terapkan pemuatan tertunda (*lazy loading*) pada gambar dan media yang berada di bawah lipatan layar (*below the fold*).
  * Gunakan proses *bundling*, *tree-shaking*, dan *minification* pada berkas JavaScript dan CSS untuk produksi.
* **Efisiensi Kueri & API:**
  * Wajib menerapkan paginasi (*offset-based* atau *cursor-based*) untuk API yang mengembalikan daftar item `> 20` baris.
  * Wajib mencegah permasalahan **N+1 Query** pada pengambilan data berelasi dengan teknik *eager loading* atau `JOIN` yang tepat.
  * Terapkan mekanisme caching untuk data statis atau data yang jarang berubah (mis. Redis, HTTP Cache Headers).
* **Metrik Utama Performa (Google Web Vitals):**
  * **Largest Contentful Paint (LCP):** `< 2.5` detik.
  * **Cumulative Layout Shift (CLS):** `< 0.1`.
  * **Interaction to Next Paint (INP) / FID:** `< 200 ms`.

## 4. Standar Keamanan & Ketahanan Sistem (Reliability)

* **Validasi & Sanitasi Data:**
  * Lakukan validasi input secara berlapis (sisi klien demi UX, sisi server demi keamanan).
  * Terapkan sanitasi dan parameterisasi input pada seluruh entri data pengguna untuk mencegah serangan **Cross-Site Scripting (XSS)**, **SQL Injection**, dan **Command Injection**.
* **Kontrol Akses & Manajemen Sesi:**
  * Terapkan kontrol akses berbasis peran (*Role-Based Access Control* / RBAC) atau *Row-Level Security* (RLS) di lapisan database/backend.
  * Kelola token autentikasi secara aman (gunakan cookie `HttpOnly`, `Secure`, dan `SameSite=Strict`).
* **Manajemen Kredensial:**
  * **DILARANG KERAS** menyimpan API Key, kata sandi, Private Key, atau rahasia lainnya secara *hardcoded* di dalam repositori. Gunakan variabel lingkungan (`process.env`).
* **Ketahanan Kondisi Ekstrem (Edge Cases):**
  * Tangani kondisi kehilangan koneksi internet (*offline mode*) dengan memberikan notifikasi yang jelas pada UI.
  * Sediakan batas waktu (*timeout*) dan mekanisme *retry* pada setiap panggilan API eksternal.
  * Sediakan *fallback UI* jika terjadi kegagalan sistem di pihak ketiga.

## 5. Standar Pengujian & Kesiapan Rilis (QA & Ops)

* **Strategi Pengujian:**
  * Terapkan pengujian skenario utama (*Happy Path*) untuk memastikan alur kerja inti berjalan sesuai spesifikasi.
  * Terapkan pengujian skenario negatif (*Negative Testing*): uji respons sistem terhadap input kosong, format salah, ukuran berkas melebihi batas, dan akses *unauthorized*.
  * Lakukan pengujian tampilan di minimal 2 browser utama (Chrome/Safari) dan 2 ukuran layar (Mobile/Desktop).
* **Kesiapan Operasional (Ops):**
  * Lakukan pencadangan (*backup*) skema dan data database sebelum melakukan rilis skala besar.
  * Hubungkan aplikasi dengan sistem pemantauan kesalahan (mis. Sentry, LogRocket) di lingkungan produksi.

## 6. Protokol Cara Kerja AI Agent

1. **Analisis Awal:** Sebelum menghasilkan kode baru, periksa dampak arsitektur, potensi celah keamanan, serta implikasi performa.
2. **Peringatan Proaktif:** Jika pengguna memberikan instruksi yang melanggar standar di atas (mis. menyarankan penyimpanan token di `localStorage` atau kueri tanpa parameterisasi), berikan peringatan proaktif beserta alternatif solusi yang aman.
3. **Ringkasan Audit:** Pada akhir pengerjaan fitur utama atau saat audit rilis, berikan ringkasan singkat berupa checklist kualitas dari kode yang baru dibuat.
4. **Checklist Go-Live:** Untuk audit kesiapan produksi secara menyeluruh, baca dan evaluasi menggunakan [references/go-live-checklist.md](./references/go-live-checklist.md). Lihat juga contoh skenario penggunaan di [examples/prompt-examples.md](./examples/prompt-examples.md).

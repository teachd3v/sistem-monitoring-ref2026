# Go-Live Readiness Checklist

Tabel daftar periksa verifikasi kelayakan aplikasi sebelum dirilis ke lingkungan produksi.

| No | Kategori | Kriteria Standar Kualitas | Status | Catatan / Bukti Verifikasi |
|---|---|---|---|---|
| 1 | UI/UX | Seluruh aksi utama memiliki 4 Feedback States (Loading, Success, Error, Empty). | [ ] | |
| 2 | UI/UX | Kontras warna teks memenuhi standar minimal WCAG 2.1 AA (`4.5:1`). | [ ] | |
| 3 | UI/UX | Layout responsif dan dapat diakses dengan baik di layar mobile (`< 768px`) dan desktop. | [ ] | |
| 4 | Arsitektur | Kode telah dipisah sesuai fungsi (UI, Business Logic, Data Access). | [ ] | |
| 5 | Database | Kolom Foreign Key dan kolom pencarian utama telah diberi Index. | [ ] | |
| 6 | Kebersihan | Seluruh debug statement (`console.log`) dan kode usang telah dibersihkan. | [ ] | |
| 7 | Keamanan | Tidak ada API Key, secret, atau token yang tersimpan di dalam repositori (menggunakan `.env`). | [ ] | |
| 8 | Keamanan | Input pengguna telah divalidasi dan disanitasi di sisi backend (mencegah XSS/SQLi). | [ ] | |
| 9 | Keamanan | Kontrol akses berbasis peran (RBAC/RLS) berfungsi sesuai kewenangan user. | [ ] | |
| 10 | Performa | Gambar telah dikompresi ke format WebP/AVIF dan media di-lazy load. | [ ] | |
| 11 | Performa | API dengan data `> 20` baris telah menggunakan sistem paginasi. | [ ] | |
| 12 | Performa | Metrik Google Web Vitals memenuhi standar (`LCP < 2.5` detik, `CLS < 0.1`). | [ ] | |
| 13 | QA | Pengujian skenario utama (*Happy Path*) berhasil tanpa kendala. | [ ] | |
| 14 | QA | Pengujian skenario negatif (*Negative Testing*) ditangani dengan pesan error yang sesuai. | [ ] | |
| 15 | Operasional | Logging & monitoring kesalahan (mis. Sentry) telah terhubung aktif di produksi. | [ ] | |

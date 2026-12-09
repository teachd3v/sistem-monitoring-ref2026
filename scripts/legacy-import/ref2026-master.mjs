// Master data REF 2026, disalin dari src/lib/reference-data.ts versi lama
// (commit 8d7dd5a) supaya impor tetap bisa diulang setelah kode lama dihapus.

export const PERIOD = {
  code: 'REF2026',
  name: 'Ramadan EduAction Festival 2026',
  startsOn: '2026-02-01',
  endsOn: '2026-03-31',
  targetAmount: 1_447_000_000,
  timezone: 'Asia/Jakarta',
  isActive: true,
};

export const ORGAN_CODES = [
  'HOLDING', 'eTAHFIDZ', 'IMZ', 'KBUU', 'TEACH', 'STIM BB', 'SSC', 'SMART', 'PIASYU', 'IK',
  'Alumni TEACH',
];

// Ejaan lain yang muncul di data lama.
export const ORGAN_ALIASES = {
  eTAHFIZH: 'eTAHFIDZ',
};

const ORGANS_WITH_DEFAULT_CAMPAIGNS = ORGAN_CODES.filter(code => code !== 'Alumni TEACH');

export const CAMPAIGNS = [
  ...ORGANS_WITH_DEFAULT_CAMPAIGNS.flatMap(organ => [
    { name: `Zakat ${organ}`, uniqueCode: null, organ, donationType: 'Zakat Umum' },
    { name: `Infak ${organ}`, uniqueCode: null, organ, donationType: 'Infak Tematik' },
    { name: `Wakaf ${organ}`, uniqueCode: null, organ, donationType: 'Wakaf' },
    { name: `${organ} Berbagi`, uniqueCode: null, organ, donationType: 'Infak Tematik' },
  ]),
  { name: 'Sedekah Penghafal Al Quran', uniqueCode: null, organ: 'HOLDING', donationType: 'Infak Tematik' },
  { name: 'Kelas Literasi Kreatif Ramadan', uniqueCode: '53', organ: 'TEACH', donationType: 'Infak Tematik' },
  { name: 'Pulang Kampung SMART', uniqueCode: '02', organ: 'SMART', donationType: 'Infak Tematik' },
  { name: 'Pelukan Ramadan untuk Guru Daerah', uniqueCode: '10', organ: 'TEACH', donationType: 'Infak Tematik' },
  { name: 'Berbagi Yatim dan Dhuafa', uniqueCode: '06', organ: 'HOLDING', donationType: 'Infak Tematik' },
  { name: 'Sedekah Quran', uniqueCode: '25', organ: 'HOLDING', donationType: 'Infak Tematik' },
  { name: 'Sedekah Subuh dan Sedekah 1 Miliar', uniqueCode: '24', organ: 'HOLDING', donationType: 'Infak Umum' },
  { name: 'Sedekah Jumat', uniqueCode: '48', organ: 'HOLDING', donationType: 'Infak Umum' },
  { name: 'Teman Tumbuh Beasiswa Etos dan BAKTINUSA', uniqueCode: '73', organ: 'TEACH', donationType: 'Infak Alumni' },
  { name: 'Ramadan Ini Jangan Biarkan Harapan Mereka Ikut Tenggelam', uniqueCode: null, organ: 'TEACH', donationType: 'Infak Tematik' },
  { name: 'Cuci AC & Bebersih 100 Masjid', uniqueCode: null, organ: 'IK', donationType: 'Infak Tematik' },
  { name: 'Sedekah Buka Puasa Daerah Bencana', uniqueCode: '44', organ: 'HOLDING', donationType: 'Infak Tematik' },
  { name: 'Infak Alumni TEACH', uniqueCode: '56', organ: 'Alumni TEACH', donationType: 'Infak Alumni' },
  { name: 'Berbagi THR Untuk Pelestari Budaya Silat', uniqueCode: null, organ: 'Alumni TEACH', donationType: 'Infak Tematik' },
  { name: 'Zakat Alumni Beasiswa Etos dan BAKTINUSA', uniqueCode: '55', organ: 'TEACH', donationType: 'Zakat Alumni' },
  { name: 'Sedekah Ramadan', uniqueCode: null, organ: 'HOLDING', donationType: 'Infak Umum' },
  { name: 'Zakat Ramadan', uniqueCode: null, organ: 'HOLDING', donationType: 'Zakat Umum' },
  { name: 'Zakat Fitrah', uniqueCode: null, organ: 'HOLDING', donationType: 'Zakat Fitrah' },
  { name: 'Project Sosial BA Jakarta', uniqueCode: '64', organ: 'TEACH', donationType: 'Infak Tematik' },
  { name: 'Project Sosial BA Surabaya', uniqueCode: '65', organ: 'TEACH', donationType: 'Infak Tematik' },
  { name: 'Project Sosial BA Palembang', uniqueCode: '66', organ: 'TEACH', donationType: 'Infak Tematik' },
  { name: 'Project Sosial BA Padang', uniqueCode: '67', organ: 'TEACH', donationType: 'Infak Tematik' },
  { name: 'Project Sosial BA Medan', uniqueCode: '68', organ: 'TEACH', donationType: 'Infak Tematik' },
  { name: 'Gerakan 1000 Pengusaha Tangguh', uniqueCode: '69', organ: 'KBUU', donationType: 'Infak Tematik' },
  { name: 'Sedekah Produktif: Satu Donatur, Satu Bisnis Bertumbuh', uniqueCode: '70', organ: 'KBUU', donationType: 'Infak Tematik' },
  { name: 'Zakat Alumni KBUU', uniqueCode: '71', organ: 'KBUU', donationType: 'Zakat Alumni' },
  { name: 'Social Project BA Surabaya', uniqueCode: '72', organ: 'TEACH', donationType: 'Infak Tematik' },
];

export const DONATION_TYPE_CODES = {
  'Wakaf': 'wakaf',
  'Infak Umum': 'infak_umum',
  'Infak Tematik': 'infak_tematik',
  'Infak Alumni': 'infak_alumni',
  'Infak Karyawan': 'infak_karyawan',
  'Zakat Umum': 'zakat_umum',
  'Zakat Alumni': 'zakat_alumni',
  'Zakat Karyawan': 'zakat_karyawan',
  'Zakat Fitrah': 'zakat_fitrah',
};

export const DONOR_TYPE_CODES = { Individu: 'individu', Corporate: 'corporate' };
export const CATEGORY_CODES = { Uang: 'uang', Barang: 'barang' };
export const METHOD_CODES = { Transfer: 'transfer', Tunai: 'tunai' };

// Penanda status "ditolak" di kolom nama_validator pada skema lama.
export const LEGACY_REJECT_MARKER = '__DITOLAK__';

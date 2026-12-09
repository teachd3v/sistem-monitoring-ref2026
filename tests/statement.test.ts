import { describe, expect, it } from 'vitest';
import { autoTag, type TaggableCampaign } from '../src/server/import/auto-tag';
import {
  formatLocalDateTime,
  generateFtNumber,
  impliedOrder,
  parseStatementAmount,
  parseStatementDate,
  resolveDate,
  splitDescription,
  type LocalDateTime,
} from '../src/server/import/statement';

const resolved = (input: string, order: 'dmy' | 'mdy' = 'mdy') => {
  const value = resolveDate(parseStatementDate(input), order);
  return value ? formatLocalDateTime(value) : null;
};

describe('parseStatementDate', () => {
  it.each([
    ['2/20/2026 6:55:00 AM', '2026-02-20 06:55:00'],
    ['2/20/2026 12:05:00 AM', '2026-02-20 00:05:00'],
    ['2/20/2026 1:05 PM', '2026-02-20 13:05:00'],
    ['25/02/2026 14:30', '2026-02-25 14:30:00'],
    ['25-02-2026', '2026-02-25 00:00:00'],
    ['2026-03-05 10:00:00', '2026-03-05 10:00:00'],
    ['2026-03-05T10:00', '2026-03-05 10:00:00'],
    ['5 Maret 2026', '2026-03-05 00:00:00'],
    ['5 March 2026 08:15', '2026-03-05 08:15:00'],
    ['Kamis, 05/03/2026 10:30:45', '2026-03-05 10:30:45'],
  ])('membaca %s', (input, expected) => {
    expect(resolved(input, 'dmy')).toBe(expected);
  });

  it('memakai urutan yang dipilih untuk tanggal ambigu', () => {
    expect(resolved('03/01/2026', 'dmy')).toBe('2026-01-03 00:00:00');
    expect(resolved('03/01/2026', 'mdy')).toBe('2026-03-01 00:00:00');
  });

  it.each(['', '31/02/2026', '2026-02-30', '13/13/2026', '2/20/2026 25:00', '2/20/2026 13:00 PM', 'besok', '5 Ramadan 2026'])(
    'menolak %j',
    input => {
      expect(resolved(input)).toBeNull();
    },
  );

  it('impliedOrder mengenali tanggal yang pasti', () => {
    expect(impliedOrder('25/02/2026')).toBe('dmy');
    expect(impliedOrder('2/25/2026 6:00 AM')).toBe('mdy');
    expect(impliedOrder('03/01/2026')).toBeNull();
    expect(impliedOrder('2026-03-01')).toBeNull();
  });
});

describe('parseStatementAmount', () => {
  it.each([
    ['259045', 259045],
    ['259045.00', 259045],
    ['259,045.00', 259045],
    ['1.000.000', 1000000],
    ['Rp 1.000.000,00', 1000000],
    ['12.345', 12345],
  ])('membaca %s', (input, expected) => {
    expect(parseStatementAmount(input)).toBe(expected);
  });

  it.each(['', '0', '-5000', '100.50', '1,5', 'abc', '1.00.000', '10000000000000000000'])('menolak %j', input => {
    expect(parseStatementAmount(input)).toBeNull();
  });
});

describe('splitDescription', () => {
  it('memisah di tanda strip terakhir', () => {
    expect(splitDescription('TUNAI Keropak Jumat - Sekolah SMART - Cibinong')).toEqual({
      description: 'TUNAI Keropak Jumat - Sekolah SMART',
      donorName: 'Cibinong',
    });
    expect(splitDescription('Transfer masuk')).toEqual({ description: 'Transfer masuk', donorName: '' });
  });
});

describe('generateFtNumber', () => {
  it('9 karakter huruf besar dan angka', () => {
    expect(generateFtNumber()).toMatch(/^[A-Z0-9]{9}$/);
  });

  it('membuang byte di atas 251 supaya distribusinya rata', () => {
    const bytes = [255, 252, 0, 1, 2, 3, 4, 5, 6, 7, 8];
    expect(generateFtNumber(size => Uint8Array.from({ length: size }, (_, i) => bytes[i] ?? 0))).toBe('ABCDEFGHI');
  });
});

describe('autoTag', () => {
  const campaigns: TaggableCampaign[] = [
    { id: 'c-code', name: 'Sedekah Quran', organId: 'holding', defaultDonationType: 'infak_tematik', uniqueCode: '25' },
    { id: 'c-zakat-smart', name: 'Zakat SMART', organId: 'smart', defaultDonationType: 'zakat_umum', uniqueCode: null },
    { id: 'c-smart', name: 'SMART Berbagi', organId: 'smart', defaultDonationType: 'infak_tematik', uniqueCode: null },
    { id: 'c-subuh', name: 'Sedekah Subuh dan Sedekah 1 Miliar', organId: 'holding', defaultDonationType: 'infak_umum', uniqueCode: '24' },
    { id: 'c-jumat', name: 'Sedekah Jumat', organId: 'holding', defaultDonationType: 'infak_umum', uniqueCode: '48' },
    { id: 'c-zakat', name: 'Zakat Ramadan', organId: 'holding', defaultDonationType: 'zakat_umum', uniqueCode: null },
    { id: 'c-default', name: 'Sedekah Ramadan', organId: 'holding', defaultDonationType: 'infak_umum', uniqueCode: null },
  ];
  // 2026-03-04 = Rabu, 2026-03-06 = Jumat.
  const at = (day: number, hour: number): LocalDateTime => ({ year: 2026, month: 3, day, hour, minute: 0, second: 0 });
  const holding = { id: 'holding', code: 'HOLDING' };
  const smart = { id: 'smart', code: 'SMART' };
  const tag = (amount: number, text: string, when: LocalDateTime, organ = holding) =>
    autoTag({ amount, rawDescription: text, transactedAt: when, sourceOrgan: organ, campaigns });

  it('kode unik paling diutamakan', () => {
    expect(tag(100025, 'zakat', at(6, 4), smart)).toMatchObject({ campaignId: 'c-code', uniqueCode: '25', rule: 'kode_unik' });
  });

  it('organ non-pusat memakai campaign organ menurut kata kunci', () => {
    expect(tag(100000, 'ZAKAT mal', at(4, 10), smart)).toMatchObject({ campaignId: 'c-zakat-smart', programOrganId: 'smart', donationTypeCode: 'zakat_umum' });
    expect(tag(100000, 'transfer', at(4, 10), smart)).toMatchObject({ campaignId: 'c-smart', rule: 'organ' });
  });

  it('fallback waktu dan kata kunci untuk organ pusat', () => {
    expect(tag(100000, 'transfer', at(4, 4))).toMatchObject({ campaignId: 'c-subuh', rule: 'subuh' });
    expect(tag(100000, 'transfer', at(6, 9))).toMatchObject({ campaignId: 'c-jumat', rule: 'jumat' });
    expect(tag(100000, 'zakat fitrah', at(4, 10))).toMatchObject({ campaignId: 'c-zakat', rule: 'zakat' });
    expect(tag(100000, 'transfer', at(4, 10))).toMatchObject({ campaignId: 'c-default', rule: 'default' });
  });

  it('menebak kategori dan metode dari keterangan', () => {
    expect(tag(100000, 'BARANG 500 mainan TUNAI', at(4, 10))).toMatchObject({ category: 'barang', method: 'tunai', donorType: 'individu' });
  });

  it('tanpa campaign yang cocok, dibiarkan kosong untuk validator', () => {
    const result = autoTag({ amount: 100000, rawDescription: 'x', transactedAt: at(4, 10), sourceOrgan: holding, campaigns: [] });
    expect(result).toMatchObject({ campaignId: null, programOrganId: 'holding', rule: 'tidak_ada' });
  });
});

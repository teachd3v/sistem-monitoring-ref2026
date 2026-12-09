import { beforeEach, describe, expect, it } from 'vitest';
import { brandingUrl } from '../src/server/repositories/periods';
import { activeBranding, createPeriod, listPeriodsFor, openBranding, updateBranding, updatePeriodFor } from '../src/server/services/periods';
import { migratedDb, type TestD1 } from './support/d1';
import { seedFixture, users } from './support/fixture';

class FakeBucket {
  objects = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  async put(key: string, bytes: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) {
    this.objects.set(key, { bytes: new Uint8Array(bytes), contentType: options?.httpMetadata?.contentType });
    return { httpEtag: `"etag-${key}"` };
  }
  async get(key: string) {
    const item = this.objects.get(key);
    if (!item) return null;
    return { body: new Blob([item.bytes.slice().buffer]).stream(), httpEtag: `"etag-${key}"`, httpMetadata: { contentType: item.contentType } };
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
  asR2() {
    return this as unknown as R2Bucket;
  }
}

const PROCESSED = Uint8Array.from([7, 7, 7]);

/** Images binding tiruan: ukuran gambar bisa disetel, dan mencatat transformasi yang diminta. */
class FakeImages {
  size = { width: 400, height: 200 };
  transforms: unknown[] = [];
  async info(stream: ReadableStream) {
    await new Response(stream).arrayBuffer();
    return { format: 'image/png', fileSize: 10, ...this.size };
  }
  input(stream: ReadableStream) {
    return {
      transform: (options: unknown) => ({
        output: async (output: unknown) => {
          await new Response(stream).arrayBuffer();
          this.transforms.push({ options, output });
          return { response: () => new Response(PROCESSED) };
        },
      }),
    };
  }
  asBinding() {
    return this as unknown as ImagesBinding;
  }
}

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

let db: TestD1;
let bucket: FakeBucket;
let images: FakeImages;
let counter = 0;
const clock = { now: () => '2026-12-09T00:00:00.000Z', newId: () => `id-${++counter}` };

function upload(kind: string, bytes: Uint8Array, name = 'logo.png') {
  const form = new FormData();
  form.set('kind', kind);
  form.set('file', new File([bytes.slice().buffer], name));
  return form;
}

const newPeriod = { code: 'ref2027', name: 'Kampanye 2027', startsOn: '2027-02-01', endsOn: '2027-03-31', targetAmount: '2000000' };

beforeEach(() => {
  db = migratedDb();
  seedFixture(db);
  bucket = new FakeBucket();
  images = new FakeImages();
});

describe('kelola periode', () => {
  it('menambah periode baru yang belum aktif, dengan kode huruf besar', async () => {
    const period = await createPeriod(db.asD1(), users.admin, newPeriod, clock);
    expect(period).toMatchObject({ code: 'REF2027', isActive: false, targetAmount: 2000000, logoUrl: null, faviconUrl: null });
    expect((await listPeriodsFor(db.asD1(), users.admin)).map(item => item.code)).toContain('REF2027');
    const audit = db.sqlite.prepare("SELECT action, entity_type FROM audit_log WHERE entity_id = ?").get(period.id);
    expect(audit).toEqual({ action: 'period.create', entity_type: 'period' });
  });

  it('menolak kode ganda, tanggal terbalik, dan target bukan angka', async () => {
    await expect(createPeriod(db.asD1(), users.admin, { ...newPeriod, code: 'REF2026' }, clock)).rejects.toMatchObject({
      details: { code: 'Kode REF2026 sudah ada.' },
    });
    await expect(
      createPeriod(db.asD1(), users.admin, { ...newPeriod, code: 'ref 27', endsOn: '2027-01-01', targetAmount: '2,5 M' }, clock),
    ).rejects.toMatchObject({ details: { code: expect.any(String), endsOn: expect.any(String), targetAmount: expect.any(String) } });
  });

  it('hanya admin yang boleh mengelola periode', async () => {
    await expect(listPeriodsFor(db.asD1(), users.validator)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(createPeriod(db.asD1(), users.finance, newPeriod, clock)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('menolak rentang tanggal baru yang membuat data periode jadi di luar rentang', async () => {
    const body = { name: 'Kampanye 2026', startsOn: '2026-02-01', endsOn: '2026-02-10', targetAmount: 1000000 };
    await expect(updatePeriodFor(db.asD1(), users.admin, 'p-2026', body, clock)).rejects.toMatchObject({
      message: expect.stringContaining('di luar rentang baru'),
    });
    const renamed = await updatePeriodFor(db.asD1(), users.admin, 'p-2026', { ...body, name: 'REF 2026', endsOn: '2026-03-31' }, clock);
    expect(renamed.name).toBe('REF 2026');
  });
});

describe('logo dan favicon per periode', () => {
  it('mengolah logo jadi WebP, menyimpannya di R2, dan menghapus logo lama saat diganti', async () => {
    const first = await updateBranding(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, 'p-2026', upload('logo', PNG), clock);
    expect(first.logoUrl).toMatch(/^\/api\/branding\/REF2026\/logo\?v=id-\d+$/);
    expect(images.transforms[0]).toMatchObject({ options: { height: 128, fit: 'scale-down' }, output: { format: 'image/webp' } });
    expect([...bucket.objects.keys()]).toHaveLength(1);

    const second = await updateBranding(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, 'p-2026', upload('logo', PNG), clock);
    expect(second.logoUrl).not.toBe(first.logoUrl);
    expect([...bucket.objects.keys()]).toHaveLength(1);
  });

  it('melayani logo lewat rute publik, dengan cache panjang hanya untuk versi terbaru', async () => {
    const period = await updateBranding(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, 'p-2026', upload('logo', PNG), clock);
    const version = new URL(period.logoUrl!, 'https://x.test').searchParams.get('v');
    const current = await openBranding(db.asD1(), bucket.asR2(), 'REF2026', 'logo', version);
    expect(current).toMatchObject({ contentType: 'image/webp', current: true });
    expect(new Uint8Array(await new Response(current.body).arrayBuffer())).toEqual(PROCESSED);
    await expect(openBranding(db.asD1(), bucket.asR2(), 'REF2026', 'logo', 'lama')).resolves.toMatchObject({ current: false });
    await expect(openBranding(db.asD1(), bucket.asR2(), 'REF2026', 'favicon', null)).rejects.toMatchObject({ code: 'not_found' });
    await expect(openBranding(db.asD1(), bucket.asR2(), 'REF2026', 'lampiran', null)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('favicon dikecilkan jadi PNG 64 px dan ikut tampil di branding periode aktif', async () => {
    await updateBranding(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, 'p-2026', upload('favicon', PNG), clock);
    expect(images.transforms[0]).toMatchObject({ options: { width: 64, height: 64 }, output: { format: 'image/png' } });
    const branding = await activeBranding(db.asD1());
    expect(branding).toMatchObject({ name: 'Kampanye 2026', logoUrl: null, faviconUrl: expect.stringContaining('/api/branding/REF2026/favicon') });
  });

  it('menolak SVG, gambar terlalu kecil, dan pengguna bukan admin', async () => {
    await expect(
      updateBranding(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, 'p-2026', upload('logo', SVG, 'logo.svg'), clock),
    ).rejects.toMatchObject({ details: { file: 'Pakai PNG, JPG, atau WebP.' } });
    images.size = { width: 16, height: 16 };
    await expect(updateBranding(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, 'p-2026', upload('favicon', PNG), clock)).rejects.toMatchObject({
      details: { file: expect.stringContaining('Minimal 32×32') },
    });
    await expect(updateBranding(db.asD1(), bucket.asR2(), images.asBinding(), users.validator, 'p-2026', upload('logo', PNG), clock)).rejects.toMatchObject({
      code: 'forbidden',
    });
    expect(bucket.objects.size).toBe(0);
  });

  it('menghapus logo dari D1 dan R2', async () => {
    await updateBranding(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, 'p-2025', upload('logo', PNG), clock);
    const form = new FormData();
    form.set('kind', 'logo');
    form.set('remove', '1');
    const period = await updateBranding(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, 'p-2025', form, clock);
    expect(period.logoUrl).toBeNull();
    expect(bucket.objects.size).toBe(0);
  });

  it('logo bawaan aplikasi dipakai langsung dari folder public', () => {
    expect(brandingUrl('REF2026', 'logo', 'asset:/ref-logo.webp')).toBe('/ref-logo.webp');
    expect(brandingUrl('REF2026', 'logo', null)).toBeNull();
  });
});

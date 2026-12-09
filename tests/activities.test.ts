import { beforeEach, describe, expect, it } from 'vitest';
import { sniffFileKind } from '../src/server/files';
import { createEvent, createPartnership, leadingCount } from '../src/server/services/activity-create';
import { openThumbnail, thumbnailKey } from '../src/server/services/activities';
import { getExportData } from '../src/server/services/export';
import { migratedDb, type TestD1 } from './support/d1';
import { ids, seedFixture, users } from './support/fixture';

class FakeBucket {
  objects = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  async put(key: string, bytes: Uint8Array | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) {
    this.objects.set(key, { bytes: new Uint8Array(bytes), contentType: options?.httpMetadata?.contentType });
    return { httpEtag: `"etag-${key}"` };
  }
  async get(key: string) {
    const item = this.objects.get(key);
    if (!item) return null;
    return { body: new Blob([item.bytes.slice().buffer]).stream(), httpEtag: `"etag-${key}"` };
  }
  async delete(keys: string | string[]) {
    for (const key of [keys].flat()) this.objects.delete(key);
  }
  asR2() {
    return this as unknown as R2Bucket;
  }
}

const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PDF = new TextEncoder().encode('%PDF-1.7 isi');
const file = (bytes: Uint8Array, name: string) => new File([bytes.slice().buffer], name);

let db: TestD1;
let bucket: FakeBucket;
let counter = 0;
const clock = { now: () => '2026-02-20T00:00:00.000Z', newId: () => `id-${++counter}` };

function eventForm(overrides: Record<string, string> = {}, files: File[] = []) {
  const form = new FormData();
  const fields = { name: 'Buka bersama', location: 'Bogor', heldOn: '2026-03-01', participants: '120 santri', organId: ids.organA, picName: 'Rina', ...overrides };
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  for (const item of files) form.append('documentation', item);
  return form;
}

beforeEach(() => {
  db = migratedDb();
  seedFixture(db);
  bucket = new FakeBucket();
});

describe('createEvent', () => {
  it('menyimpan event, lampiran di R2, dan audit log', async () => {
    const result = await createEvent(db.asD1(), bucket.asR2(), users.viewerA, eventForm({}, [file(JPEG, 'foto.jpg'), file(PDF, 'laporan.pdf')]), clock);
    expect(result.attachments).toBe(2);

    const event = db.sqlite.prepare('SELECT period_id, participant_count, created_by FROM events WHERE id = ?').get(result.id);
    expect(event).toEqual({ period_id: ids.period, participant_count: 120, created_by: users.viewerA.id });

    const attachments = db.sqlite.prepare('SELECT r2_key, content_type, kind FROM attachments WHERE event_id = ? ORDER BY sort_order').all(result.id) as { r2_key: string; content_type: string }[];
    expect(attachments.map(row => row.content_type)).toEqual(['image/jpeg', 'application/pdf']);
    expect(attachments.every(row => row.r2_key.startsWith('ref2026/events/'))).toBe(true);
    expect([...bucket.objects.keys()].sort()).toEqual(attachments.map(row => row.r2_key).sort());
  });

  it('menolak berkas yang isinya bukan gambar/PDF walau namanya .jpg', async () => {
    const fake = file(new TextEncoder().encode('<script>'), 'foto.jpg');
    await expect(createEvent(db.asD1(), bucket.asR2(), users.admin, eventForm({}, [fake]), clock)).rejects.toMatchObject({
      code: 'invalid_input',
      details: { documentation: expect.stringContaining('foto.jpg') },
    });
    expect(bucket.objects.size).toBe(0);
  });

  it('isian wajib dan tanggal dicek', async () => {
    await expect(createEvent(db.asD1(), bucket.asR2(), users.admin, eventForm({ location: ' ' }), clock)).rejects.toMatchObject({
      details: { location: 'Lokasi wajib diisi.' },
    });
    await expect(createEvent(db.asD1(), bucket.asR2(), users.admin, eventForm({ heldOn: '2026-02-30' }), clock)).rejects.toMatchObject({
      details: { heldOn: expect.any(String) },
    });
  });

  it('viewer hanya bisa melapor untuk organnya', async () => {
    await expect(createEvent(db.asD1(), bucket.asR2(), users.viewerA, eventForm({ organId: ids.organB }), clock)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('menghapus berkas R2 kalau penyimpanan ke database gagal', async () => {
    db.sqlite.exec("UPDATE periods SET is_active = 1 WHERE id = 'p-2026'");
    db.sqlite.exec('DROP TABLE audit_log');
    await expect(createEvent(db.asD1(), bucket.asR2(), users.admin, eventForm({}, [file(JPEG, 'a.jpg')]), clock)).rejects.toThrow();
    expect(bucket.objects.size).toBe(0);
    expect(db.sqlite.prepare('SELECT COUNT(*) AS n FROM events').get()).toEqual({ n: 0 });
  });
});

describe('createPartnership', () => {
  it('memisahkan dokumen PKS dan dokumentasi', async () => {
    const form = new FormData();
    for (const [key, value] of Object.entries({ partnerName: 'PT Contoh', agreedOn: '2026-02-10', organId: ids.organB, picName: 'Budi' })) form.set(key, value);
    form.append('agreement', file(PDF, 'pks.pdf'));
    form.append('documentation', file(JPEG, 'ttd.jpg'));

    const result = await createPartnership(db.asD1(), bucket.asR2(), users.finance, form, clock);
    const kinds = db.sqlite.prepare('SELECT kind FROM attachments WHERE partnership_id = ? ORDER BY kind').all(result.id);
    expect(kinds).toEqual([{ kind: 'agreement' }, { kind: 'documentation' }]);
  });
});

describe('getExportData', () => {
  it('viewer hanya mendapat data organnya', async () => {
    await createEvent(db.asD1(), bucket.asR2(), users.admin, eventForm({ organId: ids.organB, name: 'Event B' }), clock);
    await createEvent(db.asD1(), bucket.asR2(), users.admin, eventForm({ name: 'Event A' }), clock);
    const data = await getExportData(db.asD1(), users.viewerA);
    expect(data.events.map(event => event.name)).toEqual(['Event A']);
    expect(data.transactions.every(item => item.programOrgan?.id === ids.organA)).toBe(true);
  });
});

describe('helper', () => {
  it('leadingCount', () => {
    expect(leadingCount('120 santri')).toBe(120);
    expect(leadingCount('Santri dan guru')).toBeNull();
    expect(leadingCount('2026a')).toBe(2026);
  });

  it('sniffFileKind memakai isi berkas', () => {
    expect(sniffFileKind(JPEG)).toBe('jpeg');
    expect(sniffFileKind(PDF)).toBe('pdf');
    expect(sniffFileKind(Uint8Array.from([0x50, 0x4b, 0x03, 0x04]), 'pks.docx')).toBe('docx');
    expect(sniffFileKind(Uint8Array.from([0x50, 0x4b, 0x03, 0x04]), 'arsip.zip')).toBeNull();
  });
});

/** Images binding tiruan: mencatat jumlah transformasi dan bisa disetel gagal. */
class FakeImages {
  calls = 0;
  fail = false;
  input(stream: ReadableStream) {
    return {
      transform: () => ({
        output: async () => {
          this.calls++;
          await new Response(stream).arrayBuffer();
          if (this.fail) throw new Error('9412: bukan gambar');
          return { response: () => new Response(WEBP_THUMB) };
        },
      }),
    };
  }
  asBinding() {
    return this as unknown as ImagesBinding;
  }
}

const WEBP_THUMB = Uint8Array.from([0x52, 0x49, 0x46, 0x46, 9, 9]);
const readAll = async (body: ReadableStream | ArrayBuffer) => new Uint8Array(await new Response(body).arrayBuffer());

describe('openThumbnail', () => {
  let images: FakeImages;
  let photoKey: string;
  let pdfKey: string;

  beforeEach(async () => {
    images = new FakeImages();
    const result = await createEvent(db.asD1(), bucket.asR2(), users.viewerA, eventForm({}, [file(JPEG, 'foto.jpg'), file(PDF, 'laporan.pdf')]), clock);
    const rows = db.sqlite.prepare('SELECT r2_key FROM attachments WHERE event_id = ? ORDER BY sort_order').all(result.id) as { r2_key: string }[];
    [photoKey, pdfKey] = rows.map(row => row.r2_key);
  });

  it('membuat foto mini sekali, menyimpannya di R2, lalu memakai ulang', async () => {
    const first = await openThumbnail(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, photoKey);
    expect(first.contentType).toBe('image/webp');
    expect(await readAll(first.body)).toEqual(WEBP_THUMB);
    expect(bucket.objects.get(thumbnailKey(photoKey))?.contentType).toBe('image/webp');

    const second = await openThumbnail(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, photoKey);
    expect(await readAll(second.body)).toEqual(WEBP_THUMB);
    expect(images.calls).toBe(1);
  });

  it('mengirim berkas asli untuk PDF tanpa transformasi', async () => {
    const result = await openThumbnail(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, pdfKey);
    expect(result.contentType).toBe('application/pdf');
    expect(await readAll(result.body)).toEqual(PDF);
    expect(images.calls).toBe(0);
  });

  it('kembali ke foto asli kalau transformasi gagal, tanpa menyimpan foto mini', async () => {
    images.fail = true;
    const result = await openThumbnail(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, photoKey);
    expect(result.contentType).toBe('image/jpeg');
    expect(await readAll(result.body)).toEqual(JPEG);
    expect(bucket.objects.has(thumbnailKey(photoKey))).toBe(false);
  });

  it('menyembunyikan foto organ lain dari viewer dan tidak membuka foto mini lewat key-nya sendiri', async () => {
    const viewerB = { ...users.viewerA, id: 'u-viewer-b', organId: ids.organB };
    await expect(openThumbnail(db.asD1(), bucket.asR2(), images.asBinding(), viewerB, photoKey)).rejects.toMatchObject({ code: 'not_found' });
    await openThumbnail(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, photoKey);
    await expect(openThumbnail(db.asD1(), bucket.asR2(), images.asBinding(), users.admin, thumbnailKey(photoKey))).rejects.toMatchObject({ code: 'not_found' });
    expect(images.calls).toBe(1);
  });
});

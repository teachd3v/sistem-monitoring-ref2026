import { invalidInput } from '@/server/errors';
import { authed, json } from '@/server/http';
import { MAX_BRANDING_BYTES, updateBranding } from '@/server/services/periods';

/** Ganti logo/favicon periode (multipart: kind, file) atau hapus (kind, remove=1). */
export const POST = authed<{ id: string }>(async ({ db, files, images, user, request }, { id }) => {
  // Sedikit kelonggaran untuk pembungkus multipart di luar berkasnya sendiri.
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BRANDING_BYTES + 64 * 1024) {
    throw invalidInput('Gambar terlalu besar.', { file: 'Maksimal 2 MB.' });
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw invalidInput('Data formulir tidak terbaca. Coba kirim ulang.');
  }
  return json({ period: await updateBranding(db, files, images, user, id, form) });
});

import { publicRoute } from '@/server/http';
import { openBranding } from '@/server/services/periods';

// Tanpa login, tapi hanya bisa membaca logo/favicon periode, bukan berkas R2 lain.
export const GET = publicRoute<{ code: string; kind: string }>(async ({ db, files, url }, { code, kind }) => {
  const image = await openBranding(db, files, code, kind, url.searchParams.get('v'));
  return new Response(image.body, {
    headers: {
      'content-type': image.contentType,
      // URL berversi tidak pernah berubah isinya; URL lama/tanpa versi dicek ulang.
      'cache-control': image.current ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      'x-content-type-options': 'nosniff',
      etag: image.etag,
    },
  });
});

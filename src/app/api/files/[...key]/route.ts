import { authed } from '@/server/http';
import { openStoredFile } from '@/server/services/activities';

// Berkas dilayani lewat Worker (bukan URL publik R2) supaya tetap di balik login.
export const GET = authed<{ key: string[] }>(async ({ db, files, user }, { key }) => {
  const { file, object } = await openStoredFile(db, files, user, key.join('/'));
  const headers = new Headers({
    'content-type': file.contentType,
    'cache-control': 'private, max-age=3600',
    'x-content-type-options': 'nosniff',
    etag: object.httpEtag,
  });
  if (file.originalName) {
    headers.set('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.originalName)}`);
  }
  return new Response(object.body, { headers });
});

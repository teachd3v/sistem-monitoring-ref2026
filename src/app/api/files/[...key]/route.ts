import { authed } from '@/server/http';
import { openStoredFile, openThumbnail } from '@/server/services/activities';

// Berkas dilayani lewat Worker (bukan URL publik R2) supaya tetap di balik login.
// `?size=thumb` mengirim foto mini 160 px untuk daftar.
export const GET = authed<{ key: string[] }>(async ({ db, files, images, user, url }, { key }) => {
  const storedKey = key.join('/');
  if (url.searchParams.get('size') === 'thumb') {
    const thumb = await openThumbnail(db, files, images, user, storedKey);
    return new Response(thumb.body, {
      headers: {
        'content-type': thumb.contentType,
        'cache-control': 'private, max-age=86400',
        'x-content-type-options': 'nosniff',
        ...(thumb.etag ? { etag: thumb.etag } : {}),
      },
    });
  }

  const { file, object } = await openStoredFile(db, files, user, storedKey);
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

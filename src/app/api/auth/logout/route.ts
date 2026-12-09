import { deleteSession } from '@/server/repositories/auth';
import { clearedSessionCookie, hashToken, readSessionToken } from '@/server/auth/session-token';
import { json, publicRoute } from '@/server/http';

// Tidak butuh sesi yang masih berlaku: logout selalu berhasil dan selalu menghapus cookie.
export const POST = publicRoute(async ({ request, db }) => {
  const token = readSessionToken(request);
  if (token) await deleteSession(db, await hashToken(token));
  return json({ ok: true }, { headers: { 'set-cookie': clearedSessionCookie() } });
});

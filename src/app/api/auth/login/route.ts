import { sessionCookie } from '@/server/auth/session-token';
import { json, publicRoute } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { login } from '@/server/services/auth';

export const POST = publicRoute(async ({ request, db }) => {
  const result = await login(db, await readJsonBody(request), {
    ip: request.headers.get('cf-connecting-ip'),
    userAgent: request.headers.get('user-agent'),
  });
  return json({ mustChangePassword: result.mustChangePassword }, { headers: { 'set-cookie': sessionCookie(result.token) } });
});

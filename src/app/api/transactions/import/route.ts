import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { importStatement } from '@/server/services/statement-import';

export const POST = authed(async ({ db, user, request }) => {
  const result = await importStatement(db, user, await readJsonBody(request));
  // 422: file ditolak karena ada baris salah; body tetap berisi daftar kesalahannya.
  return json(result, { status: result.status === 'invalid' ? 422 : 200 });
});

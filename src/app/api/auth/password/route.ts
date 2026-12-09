import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { changeOwnPassword } from '@/server/services/auth';

export const POST = authed(
  async ({ db, user, request, auth }) => {
    await changeOwnPassword(db, user, await readJsonBody(request), auth.sessionTokenHash);
    return json({ ok: true });
  },
  { allowPendingPasswordChange: true },
);

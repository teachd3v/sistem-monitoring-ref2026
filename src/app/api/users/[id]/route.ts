import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { updateUserFor } from '@/server/services/users';

export const POST = authed<{ id: string }>(async ({ db, user, request }, { id }) =>
  json({ user: await updateUserFor(db, user, id, await readJsonBody(request)) }),
);

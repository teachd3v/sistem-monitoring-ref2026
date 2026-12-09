import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { createUser, listUsersFor } from '@/server/services/users';

export const GET = authed(async ({ db, user }) => json({ users: await listUsersFor(db, user) }));

export const POST = authed(async ({ db, user, request }) =>
  json({ user: await createUser(db, user, await readJsonBody(request)) }, { status: 201 }),
);

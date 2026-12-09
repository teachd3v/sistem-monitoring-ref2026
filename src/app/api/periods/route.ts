import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { createPeriod, listPeriodsFor } from '@/server/services/periods';

export const GET = authed(async ({ db, user }) => json({ periods: await listPeriodsFor(db, user) }));

export const POST = authed(async ({ db, user, request }) =>
  json({ period: await createPeriod(db, user, await readJsonBody(request)) }, { status: 201 }),
);

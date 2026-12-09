import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { updatePeriodFor } from '@/server/services/periods';

export const POST = authed<{ id: string }>(async ({ db, user, request }, { id }) =>
  json({ period: await updatePeriodFor(db, user, id, await readJsonBody(request)) }),
);

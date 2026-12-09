import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { copyCampaignsFrom } from '@/server/services/period-setup';

export const POST = authed<{ id: string }>(async ({ db, user, request }, { id }) =>
  json(await copyCampaignsFrom(db, user, id, await readJsonBody(request))),
);

import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { updateCampaign } from '@/server/services/period-setup';

export const POST = authed<{ id: string }>(async ({ db, user, request }, { id }) =>
  json({ campaign: await updateCampaign(db, user, id, await readJsonBody(request)) }),
);

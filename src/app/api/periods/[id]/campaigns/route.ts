import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { createCampaign, getPeriodSetup } from '@/server/services/period-setup';

/** Isi periode untuk halaman kelola: periode, semua campaign (termasuk nonaktif), dan target mingguan. */
export const GET = authed<{ id: string }>(async ({ db, user }, { id }) => json(await getPeriodSetup(db, user, id)));

export const POST = authed<{ id: string }>(async ({ db, user, request }, { id }) =>
  json({ campaign: await createCampaign(db, user, id, await readJsonBody(request)) }, { status: 201 }),
);

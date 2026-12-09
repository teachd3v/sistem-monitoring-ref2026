import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import { saveTargets } from '@/server/services/period-setup';

/** Ganti seluruh target mingguan periode: { targets: [{ label, startsOn, endsOn, cumulativeTarget }] }. */
export const POST = authed<{ id: string }>(async ({ db, user, request }, { id }) =>
  json({ targets: await saveTargets(db, user, id, await readJsonBody(request)) }),
);

import { authed, json } from '@/server/http';
import { activatePeriodFor } from '@/server/services/period-setup';

export const POST = authed<{ id: string }>(async ({ db, user }, { id }) => json({ period: await activatePeriodFor(db, user, id) }));

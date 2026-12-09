import { authed, json } from '@/server/http';
import { optionalText } from '@/server/input';
import { getReferenceData } from '@/server/services/reference';

export const GET = authed(async ({ db, user, url }) =>
  json(await getReferenceData(db, user, optionalText(url.searchParams, 'period'))),
);

import { authed, json } from '@/server/http';
import { optionalText } from '@/server/input';
import { getExportData } from '@/server/services/export';

export const GET = authed(async ({ db, user, url }) =>
  json(await getExportData(db, user, optionalText(url.searchParams, 'period'))),
);

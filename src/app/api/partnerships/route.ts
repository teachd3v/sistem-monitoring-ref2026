import { authed, json } from '@/server/http';
import { optionalText, pagination, searchTerm } from '@/server/input';
import { listPartnershipsFor } from '@/server/services/activities';

export const GET = authed(async ({ db, user, url }) => {
  const params = url.searchParams;
  return json(
    await listPartnershipsFor(
      db,
      user,
      { periodCode: optionalText(params, 'period'), organId: optionalText(params, 'organ'), search: searchTerm(params) },
      pagination(params),
    ),
  );
});

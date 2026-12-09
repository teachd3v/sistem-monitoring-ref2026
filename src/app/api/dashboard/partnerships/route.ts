import { authed, json } from '@/server/http';
import { dateRange, optionalText } from '@/server/input';
import { getPartnershipStats } from '@/server/services/activity-stats';

export const GET = authed(async ({ db, user, url }) => {
  const params = url.searchParams;
  return json(
    await getPartnershipStats(db, user, {
      periodCode: optionalText(params, 'period'),
      ...dateRange(params),
      organId: optionalText(params, 'organ'),
    }),
  );
});

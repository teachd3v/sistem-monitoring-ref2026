import { authed, json } from '@/server/http';
import { dateRange, optionalText } from '@/server/input';
import { getDashboard } from '@/server/services/dashboard';

export const GET = authed(async ({ db, user, url }) => {
  const params = url.searchParams;
  return json(
    await getDashboard(db, user, {
      periodCode: optionalText(params, 'period'),
      ...dateRange(params),
      campaignId: optionalText(params, 'campaign'),
      organId: optionalText(params, 'organ'),
    }),
  );
});

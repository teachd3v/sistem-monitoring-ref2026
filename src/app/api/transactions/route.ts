import { authed, json } from '@/server/http';
import { dateRange, optionalEnum, optionalText, pagination, searchTerm } from '@/server/input';
import { listTransactionsFor, TRANSACTION_STATUSES } from '@/server/services/transactions';

export const GET = authed(async ({ db, user, url }) => {
  const params = url.searchParams;
  return json(
    await listTransactionsFor(
      db,
      user,
      {
        periodCode: optionalText(params, 'period'),
        ...dateRange(params),
        campaignId: optionalText(params, 'campaign'),
        organId: optionalText(params, 'organ'),
        status: optionalEnum(params, 'status', TRANSACTION_STATUSES),
        search: searchTerm(params),
      },
      pagination(params),
    ),
  );
});

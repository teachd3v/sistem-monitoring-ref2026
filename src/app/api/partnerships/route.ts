import { invalidInput } from '@/server/errors';
import { MAX_FORM_BYTES } from '@/server/files';
import { authed, json } from '@/server/http';
import { dateRange, optionalText, pagination, searchTerm } from '@/server/input';
import { listPartnershipsFor } from '@/server/services/activities';
import { createPartnership } from '@/server/services/activity-create';

export const GET = authed(async ({ db, user, url }) => {
  const params = url.searchParams;
  return json(
    await listPartnershipsFor(
      db,
      user,
      { periodCode: optionalText(params, 'period'), organId: optionalText(params, 'organ'), ...dateRange(params), search: searchTerm(params) },
      pagination(params),
    ),
  );
});

export const POST = authed(async ({ db, files, user, request }) => {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_FORM_BYTES) {
    throw invalidInput('Total berkas terlalu besar. Kirim maksimal 40 MB sekaligus.');
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw invalidInput('Data formulir tidak terbaca. Coba kirim ulang.');
  }
  return json(await createPartnership(db, files, user, form), { status: 201 });
});

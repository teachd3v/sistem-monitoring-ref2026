import { notFound } from '@/server/errors';
import { authed, json } from '@/server/http';
import { readJsonBody } from '@/server/input';
import {
  editTransaction,
  markTransactionForReview,
  rejectTransaction,
  reopenTransaction,
  validateTransaction,
} from '@/server/services/transactions';

const ACTIONS = {
  edit: editTransaction,
  validate: validateTransaction,
  review: markTransactionForReview,
  reject: rejectTransaction,
  reopen: reopenTransaction,
};

export const POST = authed<{ id: string; action: string }>(async ({ db, user, request }, { id, action }) => {
  const run = ACTIONS[action as keyof typeof ACTIONS];
  if (!run) throw notFound('Aksi');
  return json({ transaction: await run(db, user, id, await readJsonBody(request)) });
});

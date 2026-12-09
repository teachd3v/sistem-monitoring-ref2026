import { authed, json } from '@/server/http';
import { issueTemporaryPassword } from '@/server/services/auth';

// Kata sandi sementara hanya dikirim sekali di respons ini; server tidak menyimpannya.
export const POST = authed<{ id: string }>(async ({ db, user }, { id }) => json(await issueTemporaryPassword(db, user, id)));

import { permissionsOf } from '@/server/auth/permissions';
import { authed, json } from '@/server/http';
import { findCredentialsById } from '@/server/repositories/auth';

export const GET = authed(
  async ({ db, user, auth }) => {
    const credentials = await findCredentialsById(db, user.id);
    return json({
      user,
      permissions: permissionsOf(user),
      auth: { method: auth.method, mustChangePassword: auth.mustChangePassword, hasPassword: Boolean(credentials?.passwordHash) },
    });
  },
  { allowPendingPasswordChange: true },
);

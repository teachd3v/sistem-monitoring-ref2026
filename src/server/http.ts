import { env } from 'cloudflare:workers';
import { authenticate, type AuthEnv, type Authentication } from './auth/session';
import type { CurrentUser } from './auth/permissions';
import { AppError } from './errors';
import { assertSameOrigin } from './request-guard';

export interface RequestContext {
  request: Request;
  user: CurrentUser;
  db: D1Database;
  files: R2Bucket;
  images: ImagesBinding;
  url: URL;
  auth: Omit<Authentication, 'user'>;
}

type WorkerEnv = AuthEnv & { FILES: R2Bucket; IMAGES: ImagesBinding };

const NO_STORE = { 'cache-control': 'private, no-store' };

export function json(data: unknown, init: ResponseInit = {}) {
  return Response.json(data, { ...init, headers: { ...NO_STORE, ...init.headers } });
}

export function errorResponse(error: unknown) {
  if (error instanceof AppError) {
    return json({ error: { code: error.code, message: error.message, fields: error.details } }, { status: error.status });
  }
  console.error('Error tak terduga:', error);
  return json(
    { error: { code: 'internal', message: 'Terjadi kesalahan di server. Coba lagi beberapa saat lagi.' } },
    { status: 500 },
  );
}

/**
 * Bungkus route handler: autentikasi lewat sesi kata sandi, lalu ubah error menjadi
 * respons JSON yang konsisten. Pengguna dengan
 * kata sandi sementara hanya boleh memanggil route yang mengizinkannya.
 */
export function authed<P = Record<string, string>>(
  handler: (context: RequestContext, params: P) => Promise<Response>,
  options: { allowPendingPasswordChange?: boolean } = {},
) {
  return async (request: Request, segment?: { params: Promise<P> | P }) => {
    try {
      assertSameOrigin(request);
      const workerEnv = env as unknown as WorkerEnv;
      const { user, ...auth } = await authenticate(request, workerEnv, { isDev: import.meta.env.DEV });
      if (auth.mustChangePassword && !options.allowPendingPasswordChange) {
        throw new AppError('password_change_required', 'Ganti dulu kata sandi sementaramu sebelum memakai aplikasi.');
      }
      const params = (await segment?.params) ?? ({} as P);
      return await handler(
        { request, user, db: workerEnv.DB, files: workerEnv.FILES, images: workerEnv.IMAGES, url: new URL(request.url), auth },
        params,
      );
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/** Route tanpa login (mis. login itu sendiri). Tetap dijaga dari request lintas situs. */
export function publicRoute<P = Record<string, string>>(
  handler: (context: { request: Request; db: D1Database; files: R2Bucket; url: URL }, params: P) => Promise<Response>,
) {
  return async (request: Request, segment?: { params: Promise<P> | P }) => {
    try {
      assertSameOrigin(request);
      const workerEnv = env as unknown as WorkerEnv;
      const params = (await segment?.params) ?? ({} as P);
      return await handler({ request, db: workerEnv.DB, files: workerEnv.FILES, url: new URL(request.url) }, params);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

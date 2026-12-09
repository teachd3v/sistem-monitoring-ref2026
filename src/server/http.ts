import { env } from 'cloudflare:workers';
import { getCurrentUser, type AuthEnv } from './auth/session';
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
}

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
 * Bungkus route handler: autentikasi lewat Cloudflare Access, lalu ubah error
 * menjadi respons JSON yang konsisten.
 */
export function authed<P = Record<string, string>>(
  handler: (context: RequestContext, params: P) => Promise<Response>,
) {
  return async (request: Request, segment?: { params: Promise<P> | P }) => {
    try {
      assertSameOrigin(request);
      const workerEnv = env as unknown as AuthEnv & { FILES: R2Bucket; IMAGES: ImagesBinding };
      const user = await getCurrentUser(request, workerEnv, { isDev: import.meta.env.DEV });
      const params = (await segment?.params) ?? ({} as P);
      return await handler(
        { request, user, db: workerEnv.DB, files: workerEnv.FILES, images: workerEnv.IMAGES, url: new URL(request.url) },
        params,
      );
    } catch (error) {
      return errorResponse(error);
    }
  };
}

import { AppError } from './errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Cookie sesi ikut terkirim otomatis, jadi request yang mengubah data wajib berasal
 * dari origin aplikasi ini sendiri (perlindungan CSRF, di samping SameSite=Strict).
 */
export function assertSameOrigin(request: Request) {
  if (SAFE_METHODS.has(request.method)) return;
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin) {
    throw new AppError('forbidden', 'Permintaan ditolak karena tidak berasal dari aplikasi ini.');
  }
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.startsWith('application/json') && !contentType.startsWith('multipart/form-data')) {
    throw new AppError('invalid_input', 'Body request harus JSON atau multipart/form-data.');
  }
}

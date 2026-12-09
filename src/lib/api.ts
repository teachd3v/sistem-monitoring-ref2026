// Klien API untuk komponen browser. Semua error diubah menjadi ApiError yang
// pesannya aman ditampilkan apa adanya.

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: Record<string, string>;
  /** Body lengkap, untuk respons error yang membawa data (mis. 422 upload). */
  readonly body: unknown;

  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}, body: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.body = body;
  }
}

/** Dikirim ke `window` setiap kali server menjawab 401; AppShell menampilkan banner login ulang. */
export const SESSION_EXPIRED_EVENT = 'monitoring:session-expired';

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  // Tanpa header ini, Cloudflare Access menjawab sesi habis dengan redirect ke halaman login
  // di domain lain. Browser memblokirnya dan error-nya tampak seperti koneksi putus.
  // Dengan header ini Access menjawab 401, sehingga pesan "sesi habis" yang tampil.
  const headers = new Headers(init.headers);
  headers.set('x-requested-with', 'XMLHttpRequest');
  try {
    response = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'network', 'Tidak bisa terhubung ke server. Periksa koneksi internet lalu coba lagi.');
  }

  const body = await response.json().catch(() => null);
  if (response.ok) return body as T;

  const error = (body as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null)?.error;
  if (response.status === 401) {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    throw new ApiError(401, 'unauthenticated', 'Sesi login sudah habis. Muat ulang halaman untuk login lagi.');
  }
  throw new ApiError(
    response.status,
    error?.code ?? 'unknown',
    error?.message ?? 'Terjadi kesalahan. Coba lagi beberapa saat lagi.',
    error?.fields ?? {},
    body,
  );
}

export function apiGet<T>(path: string, params?: Record<string, string | number | null | undefined>, signal?: AbortSignal) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== null && value !== undefined && value !== '') search.set(key, String(value));
  }
  const query = search.toString();
  return request<T>(query ? `${path}?${query}` : path, { signal });
}

export function apiPost<T>(path: string, body: unknown) {
  return request<T>(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function apiPostForm<T>(path: string, form: FormData) {
  return request<T>(path, { method: 'POST', body: form });
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof DOMException && error.name === 'AbortError') return '';
  return 'Terjadi kesalahan tak terduga. Coba lagi.';
}

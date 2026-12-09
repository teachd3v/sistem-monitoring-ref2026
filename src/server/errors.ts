export type ErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'invalid_input'
  | 'conflict'
  | 'too_many_requests'
  | 'password_change_required'
  | 'internal';

const STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  invalid_input: 400,
  conflict: 409,
  too_many_requests: 429,
  password_change_required: 403,
  internal: 500,
};

/** Error yang aman ditampilkan ke pengguna. Pesan dalam bahasa Indonesia. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, string>;

  constructor(code: ErrorCode, message: string, details?: Record<string, string>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }

  get status() {
    return STATUS[this.code];
  }
}

export const notFound = (what: string) => new AppError('not_found', `${what} tidak ditemukan.`);
export const forbidden = () => new AppError('forbidden', 'Kamu tidak punya akses untuk tindakan ini.');
export const invalidInput = (message: string, details?: Record<string, string>) =>
  new AppError('invalid_input', message, details);

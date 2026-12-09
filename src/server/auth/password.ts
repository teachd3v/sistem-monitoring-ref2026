// Hash kata sandi dengan PBKDF2-SHA256 bawaan WebCrypto (tanpa dependensi, jalan di Workers).
// Format tersimpan: 'pbkdf2-sha256$<iterasi>$<salt base64>$<hash base64>'. Iterasi ikut
// tersimpan supaya bisa dinaikkan/diturunkan nanti tanpa memaksa semua orang ganti kata sandi.

/** Batas maksimum PBKDF2 di Workers adalah 100.000 iterasi. */
export const PASSWORD_ITERATIONS = 100_000;
export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 128;

const SCHEME = 'pbkdf2-sha256';
const SALT_BYTES = 16;
const HASH_BITS = 256;
const encoder = new TextEncoder();

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), char => char.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, HASH_BITS);
  return new Uint8Array(bits);
}

/** Perbandingan dengan waktu konstan supaya lama proses tidak membocorkan isi hash. */
function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

export async function hashPassword(password: string, iterations = PASSWORD_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derive(password, salt, iterations);
  return `${SCHEME}$${iterations}$${toBase64(salt)}$${toBase64(hash)}`;
}

function parse(stored: string) {
  const [scheme, iterations, salt, hash] = stored.split('$');
  const count = Number(iterations);
  if (scheme !== SCHEME || !Number.isInteger(count) || count < 1 || !salt || !hash) return null;
  return { iterations: count, salt: fromBase64(salt), hash: fromBase64(hash) };
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  return equalBytes(await derive(password, parsed.salt, parsed.iterations), parsed.hash);
}

/** true kalau hash dibuat dengan iterasi lama; dihitung ulang saat login berhasil. */
export function needsRehash(stored: string): boolean {
  return parse(stored)?.iterations !== PASSWORD_ITERATIONS;
}

// Dipakai saat email tidak terdaftar, supaya waktu respons sama dengan email yang terdaftar.
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(password: string): Promise<void> {
  dummyHash ??= hashPassword('kata-sandi-pengganti-untuk-menyamakan-waktu');
  await verifyPassword(password, await dummyHash);
}

const COMMON_PASSWORDS = new Set([
  '1234567890', '12345678910', 'qwertyuiop', 'password123', 'passwordku', 'katasandi123', 'bismillah123',
  'ramadan2026', 'indonesia123', 'admin12345', 'asdfghjkl1', '1q2w3e4r5t', 'iloveyou123', 'sayangku123',
]);

/** Alasan kata sandi baru ditolak, atau null kalau boleh dipakai. */
export function passwordProblem(password: string, email: string | null): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Minimal ${MIN_PASSWORD_LENGTH} karakter.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Maksimal ${MAX_PASSWORD_LENGTH} karakter.`;
  const lower = password.toLowerCase();
  if (new Set(lower).size < 4) return 'Terlalu mudah ditebak. Pakai lebih banyak variasi karakter.';
  if (COMMON_PASSWORDS.has(lower)) return 'Kata sandi ini terlalu umum. Pilih yang lain.';
  const localPart = email?.split('@')[0]?.toLowerCase();
  if (localPart && localPart.length >= 4 && lower.includes(localPart)) return 'Jangan memakai bagian dari emailmu.';
  return null;
}

// Tanpa huruf/angka yang mirip (0/O, 1/l/I) supaya mudah diketik ulang dari WhatsApp.
const TEMP_ALPHABET = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Kata sandi sementara 14 karakter dari admin; wajib diganti saat login pertama. */
export function generateTemporaryPassword(length = 14): string {
  const limit = 256 - (256 % TEMP_ALPHABET.length);
  const result: string[] = [];
  while (result.length < length) {
    for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
      // Buang byte di luar kelipatan supaya setiap karakter sama peluangnya.
      if (byte < limit && result.length < length) result.push(TEMP_ALPHABET[byte % TEMP_ALPHABET.length]);
    }
  }
  return result.join('');
}

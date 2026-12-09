/** Batas panjang pola LIKE/GLOB di D1 (byte). */
export const MAX_LIKE_PATTERN_BYTES = 50;

/** Pola LIKE "mengandung", dengan wildcard input pengguna di-escape (pakai ESCAPE '\'). */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, char => `\\${char}`)}%`;
}

export function fitsLikeLimit(term: string): boolean {
  return new TextEncoder().encode(likePattern(term)).length <= MAX_LIKE_PATTERN_BYTES;
}

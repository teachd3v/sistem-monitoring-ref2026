import { describe, expect, it } from 'vitest';
import { dateRange, optionalDate, pagination, searchTerm } from '../src/server/input';
import { fitsLikeLimit, likePattern } from '../src/server/repositories/like';

const params = (query: string) => new URLSearchParams(query);

describe('input query', () => {
  it('pagination default dan batasnya', () => {
    expect(pagination(params(''))).toMatchObject({ page: 1, pageSize: 25, offset: 0 });
    expect(pagination(params('page=3&pageSize=10'))).toMatchObject({ limit: 10, offset: 20 });
    for (const bad of ['page=0', 'page=1.5', 'pageSize=101', 'pageSize=abc']) {
      expect(() => pagination(params(bad))).toThrow(expect.objectContaining({ code: 'invalid_input' }));
    }
  });

  it('tanggal harus YYYY-MM-DD yang valid', () => {
    expect(optionalDate(params('from=2026-03-01'), 'from')).toBe('2026-03-01');
    expect(optionalDate(params(''), 'from')).toBeNull();
    for (const bad of ['01/03/2026', '2026-3-1', '2026-13-01', '2026-02-30', '2025-02-29']) {
      expect(() => optionalDate(params(`from=${bad}`), 'from')).toThrow(expect.objectContaining({ code: 'invalid_input' }));
    }
  });

  it('rentang tanggal tidak boleh terbalik', () => {
    expect(() => dateRange(params('from=2026-03-02&to=2026-03-01'))).toThrow(
      expect.objectContaining({ code: 'invalid_input' }),
    );
  });

  it('kata kunci dibatasi supaya pola LIKE muat di batas D1', () => {
    expect(searchTerm(params('q=+andi+'))).toBe('andi');
    expect(() => searchTerm(params(`q=${'a'.repeat(41)}`))).toThrow(expect.objectContaining({ code: 'invalid_input' }));
    // 30 karakter wildcard jadi 60 byte setelah di-escape.
    expect(() => searchTerm(params(`q=${'%25'.repeat(30)}`))).toThrow(expect.objectContaining({ code: 'invalid_input' }));
  });

  it('likePattern meng-escape wildcard', () => {
    expect(likePattern('50%_\\')).toBe('%50\\%\\_\\\\%');
    expect(fitsLikeLimit('a'.repeat(48))).toBe(true);
    expect(fitsLikeLimit('a'.repeat(49))).toBe(false);
  });
});

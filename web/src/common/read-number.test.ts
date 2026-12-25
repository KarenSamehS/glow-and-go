import { describe, expect, it } from 'vitest';
import { readNumber } from './read-number.ts';

describe('readNumber', () => {
  it.each([
    ['1320', '1320'],
    [' ١٣٢٠ ', '1320'],
    ['49.5', '49.5'],
    ['49,90', '49.90'],
    ['100', '100'],
    ['9999', '9999'],
  ])('reads %j', (typed, sent) => {
    expect(readNumber(typed, { max: 9999, decimals: 2 })).toBe(sent);
  });

  it.each(['', '0', '-5', '1e3', '49.905', '10000', '1 000', '5.', 'abc'])(
    'refuses %j',
    (typed) => {
      expect(readNumber(typed, { max: 9999, decimals: 2 })).toBeNull();
    },
  );

  it('refuses piastres where the API takes whole pounds', () => {
    expect(readNumber('5.5', { max: 100 })).toBeNull();
  });

  it('takes zero only when asked to', () => {
    expect(readNumber('0', { max: 100, allowZero: true })).toBe('0');
  });
});

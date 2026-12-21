import { normalisePhone } from './phone';

describe('normalisePhone', () => {
  it.each([
    '01012345678',
    '+201012345678',
    '00201012345678',
    '201012345678',
    '1012345678',
    '+20 010 1234 5678',
    ' 010-1234-5678 ',
    '(010) 1234.5678',
    '٠١٠١٢٣٤٥٦٧٨',
    '\u202a+20 10 12345678\u202c',
  ])('saves %p in one format', (input) => {
    expect(normalisePhone(input)).toBe('+201012345678');
  });

  it.each(['010', '011', '012', '015'])('accepts a %s number', (prefix) => {
    expect(normalisePhone(`${prefix}12345678`)).toBe(`+2${prefix}12345678`);
  });

  it.each([
    ['nothing', ''],
    ['a missing digit', '0101234567'],
    ['an extra digit', '010123456789'],
    ['a prefix no network uses', '01312345678'],
    ['a landline', '034812345'],
    ['another country', '+971501234567'],
    ['letters', '0101234567a'],
    ['two numbers', '01012345678 01112345678'],
  ])('refuses %s', (_name, input) => {
    expect(normalisePhone(input)).toBeNull();
  });
});

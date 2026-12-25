import { cleanReference } from './instapay-reference';

describe('cleanReference', () => {
  it.each([
    '1234567890AB',
    ' 1234 5678 90ab ',
    '\u202a1234567890ab\u202c',
    '١٢٣٤٥٦٧٨٩٠ab',
  ])('saves %p in one format, so a repeat is always noticed', (input) => {
    expect(cleanReference(input)).toBe('1234567890AB');
  });

  it.each(['', '   ', '123', 'x'.repeat(51), 'IPN<script>', 'رقم العملية'])(
    'refuses %p',
    (input) => {
      expect(cleanReference(input)).toBeNull();
    },
  );
});

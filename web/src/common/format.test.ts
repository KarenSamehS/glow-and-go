import { describe, expect, it } from 'vitest';
import { formatEgp, formatTime } from './format.ts';

describe('formatEgp', () => {
  it.each([
    ['723.00', '723 EGP'],
    ['1320.00', '1,320 EGP'],
    ['1320.50', '1,320.50 EGP'],
    ['0.00', '0 EGP'],
  ])('writes %s as %s', (amount, text) => {
    expect(formatEgp(amount)).toBe(text);
  });
});

describe('formatTime', () => {
  it('uses the time in Egypt, wherever the customer is', () => {
    // Egypt is 2 hours ahead of UTC in winter and 3 in summer.
    expect(formatTime('2027-01-10T19:30:00.000Z')).toBe('Sun 10 Jan, 9:30 pm');
    expect(formatTime('2027-07-10T22:30:00.000Z')).toBe('Sun 11 Jul, 1:30 am');
  });
});

import { newOrderNumber } from './order-number';

describe('newOrderNumber', () => {
  it('looks like GG-7K4M2Q, without characters that look alike', () => {
    for (let i = 0; i < 1000; i++) {
      expect(newOrderNumber()).toMatch(/^GG-[2-9A-HJKMNP-Z]{6}$/);
    }
  });

  it('is different each time', () => {
    const numbers = Array.from({ length: 100 }, newOrderNumber);
    expect(new Set(numbers).size).toBe(100);
  });
});

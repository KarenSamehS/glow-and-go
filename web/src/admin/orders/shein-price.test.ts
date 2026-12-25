import { describe, expect, it } from 'vitest';
import { priceRules, readSheinPrice } from './shein-price.ts';

describe('readSheinPrice', () => {
  it('uses the original price when there is no discount', () => {
    expect(
      readSheinPrice({ originalPrice: ' 49,90 ', discountedPrice: '' }),
    ).toEqual({ originalPriceAed: '49.90', discountedPriceAed: '49.90' });
  });

  it('reads both prices', () => {
    expect(
      readSheinPrice({ originalPrice: '9999.99', discountedPrice: '٨٠' }),
    ).toEqual({ originalPriceAed: '9999.99', discountedPriceAed: '80' });
  });

  it.each([
    ['', ''],
    ['', '50'],
    ['10000', ''],
    ['49.999', ''],
    ['1,200', ''],
    ['100', 'abc'],
    ['100', '100.01'],
  ])('refuses "%s" with "%s"', (originalPrice, discountedPrice) => {
    expect(readSheinPrice({ originalPrice, discountedPrice })).toBeNull();
  });
});

describe('priceRules', () => {
  it('needs a discounted price only if there is one', () => {
    expect(priceRules.discountedPrice('', '100')).toBe(true);
    expect(priceRules.discountedPrice('80', '100')).toBe(true);
    expect(priceRules.discountedPrice('100.01', '100')).toMatch(/not be more/);
    expect(priceRules.discountedPrice('abc', '100')).toMatch(/Type a price/);
  });
});

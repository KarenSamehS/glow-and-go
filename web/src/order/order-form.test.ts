import { describe, expect, it } from 'vitest';
import {
  emptyOrder,
  newItem,
  type OrderValues,
  readPrice,
  readQuantity,
  rules,
  toOrderRequest,
} from './order-form.ts';

describe('readPrice', () => {
  it.each([
    ['49.90', '49.90'],
    [' 100 ', '100'],
    ['49,90', '49.90'],
    ['٤٩٫٩٠', '49.90'],
    ['9999.99', '9999.99'],
  ])('reads %s as %s', (typed, price) => {
    expect(readPrice(typed)).toBe(price);
  });

  it.each(['', '0', '-5', '1e3', 'AED 50', '49.999', '1,200', '10000'])(
    'refuses "%s"',
    (typed) => expect(readPrice(typed)).toBeNull(),
  );
});

describe('readQuantity', () => {
  it('reads Arabic digits', () => expect(readQuantity('٣')).toBe(3));

  it.each(['', '0', '100', '1.5', 'two'])('refuses "%s"', (typed) =>
    expect(readQuantity(typed)).toBeNull(),
  );
});

describe('rules', () => {
  it('needs a discounted price only if there is one', () => {
    expect(rules.discountedPrice('', '100')).toBe(true);
    expect(rules.discountedPrice('80', '100')).toBe(true);
    expect(rules.discountedPrice('100.01', '100')).toEqual(expect.any(String));
    expect(rules.discountedPrice('abc', '100')).toEqual(expect.any(String));
  });

  it.each([
    'https://ar.shein.com/dress-p-1.html',
    ' https://shein.com/x ',
    // What the SHEIN app's Share button gives, with a made-up code.
    'https://onelink.shein.com/65/abc123def456?shc=2_AbCdEfGhIjKlM',
  ])('accepts the link %s', (link) => {
    expect(rules.sheinUrl(link)).toBe(true);
  });

  it.each([
    '',
    'dress',
    'http://ar.shein.com/x',
    'https://shein.com.example.com/x',
    'https://notshein.com/x',
    'Look at this https://ar.shein.com/x',
  ])('refuses the link "%s"', (link) => {
    expect(rules.sheinUrl(link)).toEqual(expect.any(String));
  });

  it.each(['01012345678', '+20 101 234 5678', '٠١٠١٢٣٤٥٦٧٨'])(
    'accepts the phone %s',
    (phone) => expect(rules.phone(phone)).toBe(true),
  );

  it.each(['', '0101234567', '+971501234567'])(
    'refuses the phone "%s"',
    (phone) => expect(rules.phone(phone)).toEqual(expect.any(String)),
  );
});

describe('toOrderRequest', () => {
  const values: OrderValues = {
    ...emptyOrder(),
    sending: 'items',
    items: [
      { ...newItem(), sheinUrl: ' https://shein.com/x ', originalPrice: '50' },
    ],
    name: ' Test Customer ',
    phone: '01012345678',
    city: 'cairo',
  };

  it('trims text and leaves out what is empty', () => {
    const { items, ...order } = toOrderRequest(values);
    expect(order).toEqual({
      contactName: 'Test Customer',
      contactPhone: '01012345678',
      city: 'cairo',
    });
    expect(items?.[0]).toMatchObject({
      sheinUrl: 'https://shein.com/x',
      size: undefined,
      quantity: 1,
      originalPriceAed: '50',
      discountedPriceAed: '50',
    });
  });
});

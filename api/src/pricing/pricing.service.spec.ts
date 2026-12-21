import { Decimal } from '../common/money';
import { PricingService } from './pricing.service';

const pricing = new PricingService();
const d = (value: string) => new Decimal(value);

function itemPrice(
  original: string,
  discounted: string,
  { limit = '20', rate = '16.5' } = {},
) {
  const price = pricing.itemPrice({
    originalPriceAed: d(original),
    discountedPriceAed: d(discounted),
    discountLimitPercent: d(limit),
    aedToEgp: d(rate),
  });
  return [price.chargedPriceAed.toString(), price.unitPriceEgp.toString()];
}

describe('PricingService', () => {
  describe('the example in the approved design', () => {
    const line = (unitPrice: string, surcharge: string, quantity = 1) =>
      pricing.lineTotal({
        unitPriceEgp: d(unitPrice),
        heavySurchargeEgp: d(surcharge),
        quantity,
      });
    const balance = (total: Decimal, payments: string[], refunds: string[]) =>
      pricing
        .balance({
          totalEgp: total,
          confirmedPaymentsEgp: payments.map(d),
          refundsEgp: refunds.map(d),
        })
        .toString();

    it('prices the dress, the heavy bag and the order', () => {
      expect(itemPrice('100', '50')).toEqual(['80', '1320']);
      expect(itemPrice('60', '60')).toEqual(['60', '990']);

      const [dress, bag] = [line('1320', '0'), line('990', '100')];
      expect(dress.toString()).toBe('1320');
      expect(bag.toString()).toBe('1090');

      const itemsTotal = pricing.itemsTotal([dress, bag]);
      expect(itemsTotal.toString()).toBe('2410');
      expect(pricing.deposit(itemsTotal, d('30')).toString()).toBe('723');

      const total = pricing.total(itemsTotal, d('70'));
      expect(total.toString()).toBe('2480');
      expect(balance(total, ['723'], [])).toBe('1757');
    });

    it('takes the bag off when it is out of stock', () => {
      const itemsTotal = pricing.itemsTotal([
        line('1320', '0'),
        line('990', '100', 0),
      ]);
      const total = pricing.total(itemsTotal, d('70'));
      expect(total.toString()).toBe('1390');
      expect(balance(total, ['723'], [])).toBe('667');
    });

    it('goes below zero when money is owed back, and a refund settles it', () => {
      expect(balance(d('0'), ['723'], [])).toBe('-723');
      expect(balance(d('0'), ['723'], ['700'])).toBe('-23');
      expect(balance(d('0'), ['723'], ['700', '23'])).toBe('0');
    });
  });

  describe('the discount limit', () => {
    it.each([
      ['no discount', '100', '100', '100'],
      ['a discount under the limit', '100', '85', '85'],
      ['a discount at the limit', '100', '80', '80'],
      ['a discount just over the limit', '100', '79.99', '80'],
    ])('with %s', (_name, original, discounted, charged) => {
      expect(itemPrice(original, discounted)[0]).toBe(charged);
    });

    it('can be changed for one order', () => {
      expect(itemPrice('100', '50', { limit: '35' })).toEqual(['65', '1073']);
      expect(itemPrice('100', '50', { limit: '0' })).toEqual(['100', '1650']);
      expect(itemPrice('100', '50', { limit: '100' })).toEqual(['50', '825']);
    });
  });

  describe('rounding', () => {
    it.each([
      ['down below half a pound', '10', '16.549', '165'],
      ['up at exactly half a pound', '10', '16.55', '166'],
      ['up above half a pound', '10', '16.551', '166'],
    ])('rounds the item price %s', (_name, price, rate, expected) => {
      expect(itemPrice(price, price, { rate })[1]).toBe(expected);
    });

    it('is exact where floating point is not', () => {
      // 60 x 16.525 is exactly 991.5, but plain JavaScript lands just below it.
      expect(Math.round(60 * 16.525)).toBe(991);
      expect(itemPrice('60', '60', { rate: '16.525' })[1]).toBe('992');
    });

    it('works the EGP price out from the AED price that is saved', () => {
      // 10.33 less 20% is 8.264, saved as 8.26. At 25 that is 206.5, so 207.
      expect(itemPrice('10.33', '5', { rate: '25' })).toEqual(['8.26', '207']);
      // 8.264 at 62.5 would be 516.5, so 517. The saved 8.26 gives 516.25.
      expect(itemPrice('10.33', '5', { rate: '62.5' })).toEqual([
        '8.26',
        '516',
      ]);
    });

    it.each([
      ['1001', '300'], // 300.3
      ['1005', '302'], // 301.5
      ['1009', '303'], // 302.7
    ])('rounds the deposit on %s EGP to %s', (itemsTotal, deposit) => {
      expect(pricing.deposit(d(itemsTotal), d('30')).toString()).toBe(deposit);
    });
  });

  it('adds the surcharge to every piece', () => {
    const total = pricing.lineTotal({
      unitPriceEgp: d('990'),
      heavySurchargeEgp: d('100'),
      quantity: 3,
    });
    expect(total.toString()).toBe('3270');
  });
});

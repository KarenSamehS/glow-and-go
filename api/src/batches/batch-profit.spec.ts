import { Decimal } from '../common/money';
import { batchProfit, type CostedItem } from './batch-profit';

const item = (
  sheinOrderId: number | null,
  toldEgp: string,
  paidAed: string | null,
  wasBought = true,
): CostedItem => ({
  sheinOrderId,
  toldEgp: new Decimal(toldEgp),
  paidAed: paidAed === null ? null : new Decimal(paidAed),
  wasBought,
});
const sheinOrder = (id: number, aedToEgp: string | null) => ({
  id,
  aedToEgp: aedToEgp === null ? null : new Decimal(aedToEgp),
});
const egp = (...amounts: string[]) => amounts.map((x) => new Decimal(x));
/** Decimals as text, so a failing test is easy to read. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

const DONE = { itemsWithoutSheinOrder: 0, paidPrices: 0, rates: 0 };

describe('batchProfit', () => {
  it('works out the example agreed with Karen', () => {
    const profit = batchProfit({
      items: [item(1, '1650', '80'), item(1, '2500', '120')],
      sheinOrders: [sheinOrder(1, '14')],
      weightChargesEgp: egp('300'),
    });
    expect(plain(profit)).toEqual({
      sheinOrders: [
        { id: 1, toldEgp: '4150', paidAed: '200', paidEgp: '2800' },
      ],
      toldEgp: '4150',
      paidEgp: '2800',
      weightEgp: '300',
      profitEgp: '1050',
      missing: DONE,
      isFinal: true,
    });
  });

  it('uses each SHEIN order’s own rate and adds up every weight charge', () => {
    const profit = batchProfit({
      items: [item(1, '1000', '50'), item(2, '1000', '50')],
      sheinOrders: [sheinOrder(1, '14'), sheinOrder(2, '14.5')],
      weightChargesEgp: egp('100', '50.5'),
    });
    expect(plain(profit)).toMatchObject({
      paidEgp: '1425',
      weightEgp: '150.5',
      profitEgp: '424.5',
    });
  });

  it('can be a loss', () => {
    const { profitEgp, isFinal } = batchProfit({
      items: [item(1, '100', '10')],
      sheinOrders: [sheinOrder(1, '14')],
      weightChargesEgp: [],
    });
    expect([profitEgp.toString(), isFinal]).toEqual(['-40', true]);
  });

  it('rounds each SHEIN order to piasters, so the shown amounts add up', () => {
    const profit = batchProfit({
      items: [item(1, '0', '0.01'), item(2, '0', '0.01')],
      sheinOrders: [sheinOrder(1, '14.5'), sheinOrder(2, '14.5')],
      weightChargesEgp: [],
    });
    expect(plain(profit)).toMatchObject({
      sheinOrders: [{ paidEgp: '0.15' }, { paidEgp: '0.15' }],
      paidEgp: '0.3',
    });
  });

  it.each([
    [
      'an item is not in a SHEIN order',
      [item(null, '100', null)],
      '14',
      { itemsWithoutSheinOrder: 1 },
    ],
    [
      'a paid price is missing',
      [item(1, '100', null)],
      '14',
      { paidPrices: 1 },
    ],
    ['a rate is missing', [item(1, '100', '5')], null, { rates: 1 }],
  ])('is not final while %s', (_name, items, rate, missing) => {
    const profit = batchProfit({
      items,
      sheinOrders: [sheinOrder(1, rate)],
      weightChargesEgp: [],
    });
    expect(plain(profit)).toMatchObject({
      isFinal: false,
      profitEgp: '100',
      missing: { ...DONE, ...missing },
    });
  });

  it('does not wait for the price of an item that was never bought', () => {
    const { isFinal, missing } = batchProfit({
      items: [
        item(1, '100', '5'),
        item(1, '0', null, false),
        item(null, '0', null, false),
        item(2, '0', null, false),
      ],
      sheinOrders: [sheinOrder(1, '14'), sheinOrder(2, null)],
      weightChargesEgp: [],
    });
    expect([isFinal, missing]).toEqual([true, DONE]);
  });

  it('still counts what was paid for an item that was refunded', () => {
    const { profitEgp } = batchProfit({
      items: [item(1, '0', '10')],
      sheinOrders: [sheinOrder(1, '14')],
      weightChargesEgp: [],
    });
    expect(profitEgp.toString()).toBe('-140');
  });

  it('is not final for an empty batch', () => {
    const { isFinal } = batchProfit({
      items: [],
      sheinOrders: [],
      weightChargesEgp: [],
    });
    expect(isFinal).toBe(false);
  });
});

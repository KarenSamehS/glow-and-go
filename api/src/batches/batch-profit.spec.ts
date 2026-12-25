import { Decimal } from '../common/money';
import { batchProfit, type CostedItem } from './batch-profit';

const item = (toldEgp: string, paidAed: string | null): CostedItem => ({
  toldEgp: new Decimal(toldEgp),
  paidAed: paidAed === null ? null : new Decimal(paidAed),
});
const rate = new Decimal('14');
const egp = (...amounts: string[]) => amounts.map((x) => new Decimal(x));
/** Decimals as text, so a failing test is easy to read. */
const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe('batchProfit', () => {
  it('works out the example agreed with Karen', () => {
    const profit = batchProfit({
      items: [item('1650', '80'), item('2500', '120')],
      aedToEgp: rate,
      weightChargesEgp: egp('300'),
    });
    expect(plain(profit)).toEqual({
      itemsPaidEgp: ['1120', '1680'],
      toldEgp: '4150',
      paidAed: '200',
      paidEgp: '2800',
      weightEgp: '300',
      profitEgp: '1050',
      missing: { paidPrices: 0, rate: false },
      isFinal: true,
    });
  });

  it('adds up every weight charge', () => {
    const profit = batchProfit({
      items: [item('1000', '50')],
      aedToEgp: rate,
      weightChargesEgp: egp('100', '50.5'),
    });
    expect(plain(profit)).toMatchObject({
      weightEgp: '150.5',
      profitEgp: '149.5',
    });
  });

  it('can be a loss', () => {
    const { profitEgp, isFinal } = batchProfit({
      items: [item('100', '10')],
      aedToEgp: rate,
      weightChargesEgp: [],
    });
    expect([profitEgp.toString(), isFinal]).toEqual(['-40', true]);
  });

  it('rounds each item to piasters, so the shown amounts add up', () => {
    const profit = batchProfit({
      items: [item('0', '0.01'), item('0', '0.01'), item('0', null)],
      aedToEgp: new Decimal('14.5'),
      weightChargesEgp: [],
    });
    expect(plain(profit)).toMatchObject({
      itemsPaidEgp: ['0.15', '0.15', null],
      paidEgp: '0.3',
    });
  });

  it('has no EGP cost until the rate is typed', () => {
    const profit = batchProfit({
      items: [item('100', '5')],
      aedToEgp: null,
      weightChargesEgp: [],
    });
    expect(profit).toMatchObject({ itemsPaidEgp: [null], paidEgp: null });
  });

  it.each([
    ['a paid price is missing', null, rate, { paidPrices: 1, rate: false }],
    ['the rate is missing', '5', null, { paidPrices: 0, rate: true }],
  ])('is not final while %s', (_name, paidAed, aedToEgp, missing) => {
    const profit = batchProfit({
      items: [item('100', paidAed)],
      aedToEgp,
      weightChargesEgp: [],
    });
    expect(plain(profit)).toMatchObject({
      isFinal: false,
      profitEgp: '100',
      missing,
    });
  });

  it('still counts what was paid for an item that was refunded', () => {
    const { profitEgp } = batchProfit({
      items: [item('0', '10')],
      aedToEgp: rate,
      weightChargesEgp: [],
    });
    expect(profitEgp.toString()).toBe('-140');
  });

  it('is not final for an empty batch, and misses nothing', () => {
    const { isFinal, missing } = batchProfit({
      items: [],
      aedToEgp: null,
      weightChargesEgp: [],
    });
    expect([isFinal, missing]).toEqual([false, { paidPrices: 0, rate: false }]);
  });
});

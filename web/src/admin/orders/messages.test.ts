import { describe, expect, it } from 'vitest';
import { newOrder, pricedOrder } from '../test-dashboard.tsx';
import { orderMessage, whatsappLink } from './messages.ts';
import type { AdminOrder, OrderPayment } from './orders-api.ts';

const FACTS = {
  trackUrl: 'https://glow.example/track',
  alexandriaFeeEgp: '70',
  batchDate: null,
};
const PRICE = pricedOrder().price!;
const REJECTED: OrderPayment = {
  id: 5,
  type: 'deposit',
  status: 'rejected',
  expectedEgp: '693.00',
  confirmedEgp: null,
  instapayReference: 'TEST1234',
  hasScreenshot: true,
  rejectNote: 'The transfer did not arrive.',
  submittedAt: '2027-01-05T12:00:00.000Z',
  reviewedBy: 'owner@example.com',
  reviewedAt: '2027-01-05T13:00:00.000Z',
};

describe('The WhatsApp message', () => {
  it('tells the price, the deposit and until when, in Egypt’s time', () => {
    const text = orderMessage(pricedOrder(), FACTS);
    expect(text).toContain('Hi Mariam!');
    expect(text).toContain('GG-7K4M2Q');
    expect(text).toContain('2,310 EGP');
    expect(text).toContain('693 EGP by Wed 6 Jan, 12:00 pm');
    expect(text).toContain('https://glow.example/track');
  });

  it('asks only for the rest of a deposit that is partly paid', () => {
    const text = orderMessage(
      pricedOrder({ paidEgp: '600.00', balanceEgp: '1710.00' }),
      FACTS,
    );
    expect(text).toContain('93 EGP');
    // Once part of it is paid, the price no longer runs out.
    expect(text).not.toContain('6 Jan');
  });

  it('does not ask for a payment that is being checked', () => {
    const text = orderMessage(pricedOrder({ paymentInReview: true }), FACTS);
    expect(text).toContain('checking');
    expect(text).not.toContain('693');
  });

  it('says why a payment was rejected', () => {
    const text = orderMessage(pricedOrder({ payments: [REJECTED] }), FACTS);
    expect(text).toContain('The transfer did not arrive.');
    expect(text).toContain('693 EGP');
  });

  it('asks for nothing at an old price', () => {
    const text = orderMessage(pricedOrder({ quoteExpired: true }), FACTS);
    expect(text).toContain('expired');
    expect(text).not.toContain('EGP');
  });

  it.each([
    ['Alexandria', { city: 'alexandria', courierFeeEgp: null }, '70 EGP'],
    ['Cairo', { city: 'cairo', courierFeeEgp: '190.00' }, '190 EGP'],
  ] as const)('offers delivery in %s with its fee', (_city, change, fee) => {
    const text = orderMessage(
      pricedOrder({ status: 'arrived', ...change }),
      FACTS,
    );
    expect(text).toContain('free pickup');
    expect(text).toContain(fee);
  });

  it('never makes up a fee for Cairo', () => {
    const text = orderMessage(
      pricedOrder({ status: 'arrived', city: 'cairo' }),
      FACTS,
    );
    expect(text).not.toMatch(/[0-9] EGP/);
  });

  it('asks for the balance when the order goes out, unless it is paid', () => {
    const order = { status: 'out_for_delivery', paidEgp: '693.00' } as const;
    expect(
      orderMessage(pricedOrder({ ...order, balanceEgp: '1687.00' }), FACTS),
    ).toContain('1,687 EGP');
    expect(
      orderMessage(pricedOrder({ ...order, balanceEgp: '0.00' }), FACTS),
    ).toContain('fully paid');
  });

  it('gives the batch’s day once the deposit is paid', () => {
    const order = pricedOrder({
      status: 'deposit_paid',
      batch: { id: 3, name: 'January' },
      price: PRICE,
    });
    expect(
      orderMessage(order, { ...FACTS, batchDate: '2027-01-10' }),
    ).toContain('Sun 10 Jan');
  });

  describe('to a customer who pays no deposit', () => {
    const skipped = (change: Partial<AdminOrder> = {}) =>
      pricedOrder({
        status: 'deposit_paid',
        price: { ...PRICE, depositEgp: '0.00' },
        ...change,
      });

    it('gives the price, and says when to pay it', () => {
      const text = orderMessage(skipped(), {
        ...FACTS,
        batchDate: '2027-01-10',
      });
      expect(text).toContain('no deposit');
      expect(text).toContain('2,310 EGP');
      expect(text).toContain('Sun 10 Jan');
      expect(text).not.toContain('received');
    });

    it('asks for the whole amount, and forgets a rejected deposit', () => {
      const text = orderMessage(
        skipped({
          status: 'out_for_delivery',
          balanceEgp: '2380.00',
          payments: [REJECTED],
        }),
        FACTS,
      );
      expect(text).toContain('The amount to pay is 2,380 EGP');
      expect(text).not.toContain('did not arrive');
    });
  });

  it('opens a chat with the customer, with the text written', () => {
    expect(whatsappLink(newOrder(), 'Hi & welcome?\nBye')).toBe(
      'https://wa.me/201012345678?text=Hi%20%26%20welcome%3F%0ABye',
    );
  });
});

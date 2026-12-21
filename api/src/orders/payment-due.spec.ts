import { Decimal } from '../common/money';
import { OrderStatus, type PaymentStatus } from '../generated/prisma/enums';
import { getPaymentDue, isQuoteExpired } from './payment-due';

const d = (value: string) => new Decimal(value);

describe('isQuoteExpired', () => {
  const quoteExpiresAt = new Date('2027-01-02T12:00:00Z');
  const inTime = new Date('2027-01-02T11:59:59Z');
  const late = new Date('2027-01-02T12:00:01Z');
  const quoted = (...statuses: PaymentStatus[]) => ({
    status: OrderStatus.quoted,
    quoteExpiresAt,
    payments: statuses.map((status) => ({ status })),
  });

  it('expires when the time is up, not before', () => {
    expect(isQuoteExpired(quoted(), inTime)).toBe(false);
    expect(isQuoteExpired(quoted(), quoteExpiresAt)).toBe(true);
    expect(isQuoteExpired(quoted(), late)).toBe(true);
  });

  it('stays open while a payment waits or once part is confirmed', () => {
    expect(isQuoteExpired(quoted('pending'), late)).toBe(false);
    expect(isQuoteExpired(quoted('confirmed'), late)).toBe(false);
    expect(isQuoteExpired(quoted('rejected', 'pending'), late)).toBe(false);
  });

  it('expires when every payment was rejected', () => {
    expect(isQuoteExpired(quoted('rejected', 'rejected'), late)).toBe(true);
  });

  it.each(Object.values(OrderStatus).filter((status) => status !== 'quoted'))(
    'never says a %s order expired',
    (status) => {
      expect(isQuoteExpired({ ...quoted(), status }, late)).toBe(false);
    },
  );
});

describe('getPaymentDue', () => {
  const order = {
    status: OrderStatus.quoted as OrderStatus,
    quoteExpired: false,
    paymentInReview: false,
    depositEgp: d('723'),
    paidEgp: d('0'),
    balanceEgp: d('2480'),
  };
  const due = (change: Partial<typeof order>) => {
    const result = getPaymentDue({ ...order, ...change });
    return result && [result.type, result.amountEgp.toString()];
  };

  it('asks for the deposit on a quoted order', () => {
    expect(due({})).toEqual(['deposit', '723']);
  });

  it('asks for the rest of a deposit that is partly paid', () => {
    expect(due({ paidEgp: d('700') })).toEqual(['deposit', '23']);
  });

  it.each(['out_for_delivery', 'ready_for_pickup'] as const)(
    'asks for the balance on a %s order',
    (status) => {
      const paid = { paidEgp: d('723'), balanceEgp: d('1757') };
      expect(due({ status, ...paid })).toEqual(['balance', '1757']);
      expect(due({ status, balanceEgp: d('0') })).toBeNull();
      expect(due({ status, balanceEgp: d('-23') })).toBeNull();
    },
  );

  it.each([
    'requested',
    'deposit_paid',
    'ordered',
    'arrived',
    'delivered',
    'cancelled',
  ] as const)('asks for nothing on a %s order', (status) => {
    expect(due({ status })).toBeNull();
  });

  it('asks for nothing after the quote expires or during a review', () => {
    expect(due({ quoteExpired: true })).toBeNull();
    expect(due({ paymentInReview: true })).toBeNull();
  });
});

import { Decimal } from '../common/money';
import { OrderStatus } from '../generated/prisma/enums';
import { whyCannotMove } from './status-moves';

const order = {
  status: OrderStatus.requested as OrderStatus,
  deliveryMethod: 'courier' as 'courier' | 'pickup' | null,
  batchId: 1 as number | null,
  balanceEgp: new Decimal('1757') as Decimal | null,
  paymentInReview: false,
  hasConfirmedPayment: true,
  everyItemOutOfStock: false,
};
const why = (change: Partial<typeof order>, to: OrderStatus) =>
  whyCannotMove({ ...order, ...change }, to);

describe('whyCannotMove', () => {
  it('allows only the moves in the approved design', () => {
    // Everything a move could need is there, so only the order of the statuses
    // can refuse one.
    const ready = {
      balanceEgp: new Decimal(0),
      hasConfirmedPayment: false,
    };
    const allowed = Object.values(OrderStatus).flatMap((status) =>
      Object.values(OrderStatus)
        .filter(
          (to) =>
            why({ ...ready, status }, to) === null ||
            why({ ...ready, status, deliveryMethod: 'pickup' }, to) === null ||
            why({ ...ready, status, everyItemOutOfStock: true }, to) === null,
        )
        .map((to) => `${status} > ${to}`),
    );
    expect(allowed).toEqual([
      'requested > cancelled',
      'quoted > cancelled',
      'deposit_paid > ordered',
      'deposit_paid > cancelled',
      'ordered > arrived',
      'ordered > cancelled',
      'arrived > out_for_delivery',
      'arrived > ready_for_pickup',
      'out_for_delivery > delivered',
      'ready_for_pickup > delivered',
    ]);
  });

  it('sends quoted and deposit paid to where they are made', () => {
    expect(why({}, 'quoted')).toMatch(/confirm the price/i);
    expect(why({ status: 'quoted' }, 'deposit_paid')).toMatch(
      /confirm the deposit/i,
    );
  });

  it('needs a batch before ordering from SHEIN', () => {
    const paid = { status: OrderStatus.deposit_paid };
    expect(why(paid, 'ordered')).toBeNull();
    expect(why({ ...paid, batchId: null }, 'ordered')).toMatch(
      /customer order in an order/,
    );
  });

  it('matches the delivery method', () => {
    const courier = { status: OrderStatus.arrived };
    const pickup = { ...courier, deliveryMethod: 'pickup' as const };
    expect(why(courier, 'out_for_delivery')).toBeNull();
    expect(why(courier, 'ready_for_pickup')).toMatch(/courier/);
    expect(why(pickup, 'ready_for_pickup')).toBeNull();
    expect(why(pickup, 'out_for_delivery')).toMatch(/pickup/);
  });

  it.each(['out_for_delivery', 'ready_for_pickup'] as const)(
    'waits for the customer to choose before %s',
    (to) => {
      expect(why({ status: 'arrived', deliveryMethod: null }, to)).toMatch(
        /not chosen/,
      );
    },
  );

  it.each(['out_for_delivery', 'ready_for_pickup'] as const)(
    'needs the whole balance before %s becomes delivered',
    (status) => {
      const due = (balance: string) =>
        why({ status, balanceEgp: new Decimal(balance) }, 'delivered');
      expect(due('0.01')).toMatch(/balance/);
      expect(due('0')).toBeNull();
      // Money owed to the customer is refunded after delivery.
      expect(due('-990')).toBeNull();
    },
  );

  it.each(['requested', 'quoted'] as const)(
    'cancels a %s order only if nothing was paid',
    (status) => {
      expect(
        why({ status, hasConfirmedPayment: false }, 'cancelled'),
      ).toBeNull();
      expect(why({ status }, 'cancelled')).toMatch(/paid/);
    },
  );

  it.each(['quoted', 'deposit_paid', 'ordered'] as const)(
    'cancels a paid %s order only if every item is out of stock',
    (status) => {
      expect(why({ status }, 'cancelled')).toMatch(/out of stock/);
      expect(
        why({ status, everyItemOutOfStock: true }, 'cancelled'),
      ).toBeNull();
    },
  );

  it('does not cancel while a payment waits to be checked', () => {
    expect(
      why(
        {
          status: 'quoted',
          hasConfirmedPayment: false,
          paymentInReview: true,
        },
        'cancelled',
      ),
    ).toMatch(/waiting/);
  });
});

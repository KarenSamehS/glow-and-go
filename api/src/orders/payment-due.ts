import { Decimal } from '../common/money';
import type {
  OrderStatus,
  PaymentStatus,
  PaymentType,
} from '../generated/prisma/enums';

/**
 * A quote runs out when its time is up with no deposit. It stays open while a
 * payment waits for review, or once part of the deposit is confirmed. Payments
 * are only accepted before the quote expires, so a waiting one was in time.
 */
export function isQuoteExpired(
  order: {
    status: OrderStatus;
    quoteExpiresAt: Date | null;
    payments: { status: PaymentStatus }[];
  },
  now: Date,
): boolean {
  return (
    order.status === 'quoted' &&
    order.quoteExpiresAt !== null &&
    order.quoteExpiresAt <= now &&
    order.payments.every((payment) => payment.status === 'rejected')
  );
}

/** What the customer should pay now, or null if there is nothing to pay. */
export function getPaymentDue(order: {
  status: OrderStatus;
  quoteExpired: boolean;
  paymentInReview: boolean;
  depositEgp: Decimal | null;
  paidEgp: Decimal;
  balanceEgp: Decimal | null;
}): { type: PaymentType; amountEgp: Decimal } | null {
  if (order.quoteExpired || order.paymentInReview) return null;
  if (order.depositEgp === null || order.balanceEgp === null) return null;

  switch (order.status) {
    case 'quoted':
      return ifPositive('deposit', order.depositEgp.sub(order.paidEgp));
    // The balance is paid when the order reaches the customer, not before.
    case 'out_for_delivery':
    case 'ready_for_pickup':
      return ifPositive('balance', order.balanceEgp);
    default:
      return null;
  }
}

function ifPositive(type: PaymentType, amountEgp: Decimal) {
  return amountEgp.gt(0) ? { type, amountEgp } : null;
}

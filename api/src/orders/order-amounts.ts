import { Decimal } from '../common/money';
import type { OrderStatus, PaymentStatus } from '../generated/prisma/enums';
import type { PricingService } from '../pricing/pricing.service';
import { isQuoteExpired } from './payment-due';

/** What an order's payments and refunds add up to, for Karen and customers. */
export function getOrderAmounts(
  order: {
    status: OrderStatus;
    quoteExpiresAt: Date | null;
    totalEgp: Decimal | null;
    payments: { status: PaymentStatus; confirmedEgp: Decimal | null }[];
    refunds: { amountEgp: Decimal }[];
  },
  pricing: PricingService,
  now: Date,
) {
  const confirmedPaymentsEgp = order.payments
    .filter((payment) => payment.status === 'confirmed')
    .map((payment) => payment.confirmedEgp ?? new Decimal(0));
  const refundsEgp = order.refunds.map((refund) => refund.amountEgp);
  return {
    quoteExpired: isQuoteExpired(order, now),
    paymentInReview: order.payments.some(
      (payment) => payment.status === 'pending',
    ),
    paidEgp: Decimal.sum(0, ...confirmedPaymentsEgp),
    refundedEgp: Decimal.sum(0, ...refundsEgp),
    /** Null until the price is confirmed. */
    balanceEgp:
      order.totalEgp &&
      pricing.balance({
        // Nothing is charged for a cancelled order, so any money paid is owed
        // back.
        totalEgp:
          order.status === 'cancelled' ? new Decimal(0) : order.totalEgp,
        confirmedPaymentsEgp,
        refundsEgp,
      }),
  };
}

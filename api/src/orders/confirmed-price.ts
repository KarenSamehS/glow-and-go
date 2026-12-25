import { type Decimal, formatMoney } from '../common/money';
import type { ConfirmedPriceDto } from './track-order.dto';

/** These fields are all empty until the price is confirmed, then all filled. */
export function confirmedPrice(order: {
  itemsTotalEgp: Decimal | null;
  deliveryFeeEgp: Decimal | null;
  totalEgp: Decimal | null;
  depositEgp: Decimal | null;
  quoteExpiresAt: Date | null;
}): ConfirmedPriceDto | null {
  const { itemsTotalEgp, deliveryFeeEgp, totalEgp, depositEgp } = order;
  if (
    !itemsTotalEgp ||
    !deliveryFeeEgp ||
    !totalEgp ||
    !depositEgp ||
    !order.quoteExpiresAt
  ) {
    return null;
  }
  return {
    itemsTotalEgp: formatMoney(itemsTotalEgp),
    deliveryFeeEgp: formatMoney(deliveryFeeEgp),
    totalEgp: formatMoney(totalEgp),
    depositEgp: formatMoney(depositEgp),
    expiresAt: order.quoteExpiresAt,
  };
}

import { type Decimal, formatMoney, moneyOrNull } from '../common/money';
import type { ConfirmedPriceDto } from './track-order.dto';

/**
 * These fields are empty until the price is confirmed. The delivery fee stays
 * empty until the customer chooses delivery or pickup.
 */
export function confirmedPrice(order: {
  itemsTotalEgp: Decimal | null;
  deliveryFeeEgp: Decimal | null;
  totalEgp: Decimal | null;
  depositEgp: Decimal | null;
  quoteExpiresAt: Date | null;
}): ConfirmedPriceDto | null {
  const { itemsTotalEgp, deliveryFeeEgp, totalEgp, depositEgp } = order;
  if (!itemsTotalEgp || !totalEgp || !depositEgp || !order.quoteExpiresAt) {
    return null;
  }
  return {
    itemsTotalEgp: formatMoney(itemsTotalEgp),
    deliveryFeeEgp: moneyOrNull(deliveryFeeEgp),
    totalEgp: formatMoney(totalEgp),
    depositEgp: formatMoney(depositEgp),
    expiresAt: order.quoteExpiresAt,
  };
}

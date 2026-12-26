import {
  type City,
  type OrderStatus,
  paysNoDeposit,
} from '../../api/orders.ts';
import type { PillLook } from '../parts/Pill.tsx';
import type { OrderSummary, RemovedReason } from './orders-api.ts';

export const NO_DEPOSIT = 'No deposit';

export const STATUS: Record<OrderStatus, { label: string; look: PillLook }> = {
  requested: { label: 'Waiting for price', look: 'waiting' },
  quoted: { label: 'Price confirmed', look: 'light' },
  deposit_paid: { label: 'Deposit paid', look: 'pink' },
  ordered: { label: 'Ordered from SHEIN', look: 'blush' },
  arrived: { label: 'Arrived in Egypt', look: 'blush' },
  out_for_delivery: { label: 'Out for delivery', look: 'pink' },
  ready_for_pickup: { label: 'Ready for pickup', look: 'pink' },
  delivered: { label: 'Delivered', look: 'done' },
  cancelled: { label: 'Cancelled', look: 'over' },
};

/** The status to show, also for an expired price or a skipped deposit. */
export function statusWords(order: OrderSummary) {
  const words = STATUS[order.status];
  if (order.quoteExpired) {
    return { ...words, label: 'Price expired', look: 'over' as const };
  }
  return order.status === 'deposit_paid' && paysNoDeposit(order)
    ? { ...words, label: NO_DEPOSIT }
    : words;
}

export const REASON: Record<RemovedReason, string> = {
  out_of_stock: 'Out of stock',
  wrong: 'Wrong item',
  damaged: 'Damaged',
};

export const CITY: Record<City, string> = {
  alexandria: 'Alexandria',
  cairo: 'Cairo',
};

/** Such as "Delivery, Cairo", or only the city until the customer chooses. */
export function whereTo({ city, deliveryMethod }: OrderSummary): string {
  if (deliveryMethod === null) return CITY[city];
  return `${deliveryMethod === 'pickup' ? 'Pickup' : 'Delivery'}, ${CITY[city]}`;
}

/** Such as "Size M, Pink, 2 pieces". */
export function itemDetails(item: {
  size: string | null;
  color: string | null;
  quantity: number;
}): string {
  return [
    item.size && (/size/i.test(item.size) ? item.size : `Size ${item.size}`),
    item.color,
    item.quantity === 1 ? '1 piece' : `${item.quantity} pieces`,
  ]
    .filter(Boolean)
    .join(', ');
}

/** True while the owner still has to read the customer's cart. */
export function needsCartItems(
  order: Pick<OrderSummary, 'cartUrl' | 'estimatedItemsEgp' | 'status'>,
): boolean {
  return (
    order.cartUrl !== null &&
    order.estimatedItemsEgp === null &&
    order.status === 'requested'
  );
}

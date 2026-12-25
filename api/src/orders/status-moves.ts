import type { Decimal } from '../common/money';
import type { DeliveryMethod, OrderStatus } from '../generated/prisma/enums';

interface OrderFacts {
  status: OrderStatus;
  deliveryMethod: DeliveryMethod | null;
  batchId: number | null;
  balanceEgp: Decimal | null;
  paymentInReview: boolean;
  hasConfirmedPayment: boolean;
  everyItemOutOfStock: boolean;
}

/** The status each move starts from. Cancelling has its own rules below. */
const COMES_FROM: Partial<Record<OrderStatus, OrderStatus[]>> = {
  ordered: ['deposit_paid'],
  arrived: ['ordered'],
  out_for_delivery: ['arrived'],
  ready_for_pickup: ['arrived'],
  delivered: ['out_for_delivery', 'ready_for_pickup'],
};

/**
 * Says why Karen cannot move an order to a status, or null if she can.
 *
 * "Quoted" and "deposit paid" are never chosen: confirming the price or the
 * deposit makes them.
 */
export function whyCannotMove(
  order: OrderFacts,
  to: OrderStatus,
): string | null {
  switch (to) {
    case 'requested':
      return 'An order cannot go back to requested.';
    case 'quoted':
      return 'To quote an order, confirm the price.';
    case 'deposit_paid':
      return 'To mark the deposit as paid, confirm the deposit payment.';
    case 'cancelled':
      return whyCannotCancel(order);
  }

  if (!COMES_FROM[to]?.includes(order.status)) {
    return `An order cannot go from ${name(order.status)} to ${name(to)}.`;
  }
  if (to === 'ordered' && order.batchId === null) {
    return 'Put the order in a batch first.';
  }
  const goesOut = to === 'out_for_delivery' || to === 'ready_for_pickup';
  if (goesOut && order.deliveryMethod === null) {
    return 'The customer has not chosen delivery or pickup yet.';
  }
  if (to === 'out_for_delivery' && order.deliveryMethod === 'pickup') {
    return 'This order is for pickup.';
  }
  if (to === 'ready_for_pickup' && order.deliveryMethod === 'courier') {
    return 'This order goes by courier.';
  }
  if (to === 'delivered' && (!order.balanceEgp || order.balanceEgp.gt(0))) {
    return 'Confirm the whole balance first.';
  }
  return null;
}

function whyCannotCancel(order: OrderFacts): string | null {
  switch (order.status) {
    case 'requested':
    case 'quoted':
    case 'deposit_paid':
    case 'ordered':
      break;
    default:
      return `An order that is ${name(order.status)} cannot be cancelled.`;
  }
  if (order.paymentInReview) {
    return 'A payment is waiting. Confirm or reject it first.';
  }
  const isUnpaid =
    ['requested', 'quoted'].includes(order.status) &&
    !order.hasConfirmedPayment;
  return isUnpaid || order.everyItemOutOfStock
    ? null
    : 'An order that is paid can be cancelled only when every item is out of stock.';
}

/** A status as people read it, such as "out for delivery". */
const name = (status: OrderStatus) => status.replaceAll('_', ' ');

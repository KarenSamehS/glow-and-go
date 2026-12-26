import { callApi, postJson } from './client.ts';

export type City = 'alexandria' | 'cairo';
export type DeliveryMethod = 'courier' | 'pickup';
export type PaymentType = 'deposit' | 'balance';
export type OrderStatus =
  | 'requested'
  | 'quoted'
  | 'deposit_paid'
  | 'ordered'
  | 'arrived'
  | 'out_for_delivery'
  | 'ready_for_pickup'
  | 'delivered'
  | 'cancelled';

export interface OrderRequest {
  contactName: string;
  contactPhone: string;
  city: City;
  /** Sent instead of items, never with them. */
  cartUrl?: string;
  items?: {
    sheinUrl: string;
    size?: string;
    color?: string;
    quantity: number;
  }[];
}

/** What a customer needs to open an order. */
export interface OrderLogin {
  orderNumber: string;
  phone: string;
}

export interface TrackedItem {
  /** What it is, for an item we entered from the customer's cart. */
  description: string | null;
  sheinUrl: string | null;
  size: string | null;
  color: string | null;
  quantity: number;
  removedQuantity: number;
  removedReason: 'out_of_stock' | 'wrong' | 'damaged' | null;
  /** Null until the price is confirmed, as is the total. */
  priceEachEgp: string | null;
  /** For the pieces still on the order. */
  lineTotalEgp: string | null;
}

export interface PaymentDue {
  type: PaymentType;
  amountEgp: string;
  instapayAddress: string | null;
}

/** The API's TrackedOrderDto, where each field is explained. */
export interface TrackedOrder {
  orderNumber: string;
  status: OrderStatus;
  quoteExpired: boolean;
  timeline: { status: OrderStatus; at: string }[];
  items: TrackedItem[];
  price: {
    itemsTotalEgp: string;
    deliveryFeeEgp: string | null;
    totalEgp: string;
    depositEgp: string;
    expiresAt: string;
  } | null;
  deliveryMethod: DeliveryMethod | null;
  /** Not null while the customer can choose, or change, delivery or pickup. */
  deliveryChoice: { courierFeeEgp: string | null } | null;
  paidEgp: string;
  refundedEgp: string;
  /** Below zero is money owed to the customer. */
  balanceEgp: string | null;
  paymentInReview: boolean;
  rejectedPayment: { type: PaymentType; note: string | null } | null;
  paymentDue: PaymentDue | null;
}

/**
 * True if this customer pays everything when the order arrives. The order then
 * passes "deposit_paid" with a deposit of 0.
 */
export function paysNoDeposit(order: Pick<TrackedOrder, 'price'>): boolean {
  return order.price !== null && Number(order.price.depositEgp) === 0;
}

/** Sending the same key again never makes a second order. */
export function placeOrder(
  order: OrderRequest,
  idempotencyKey: string,
): Promise<{ orderNumber: string }> {
  return postJson('/orders', order, { 'Idempotency-Key': idempotencyKey });
}

export function trackOrder(
  { orderNumber, phone }: OrderLogin,
  signal?: AbortSignal,
): Promise<TrackedOrder> {
  return callApi('/orders/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ orderNumber, phone }),
    signal,
  });
}

/** Sending the same payment again never counts it twice. */
export function sendPayment(
  { orderNumber, phone }: OrderLogin,
  payment: { type: PaymentType; instapayReference: string; screenshot: File },
): Promise<unknown> {
  const body = new FormData();
  body.set('phone', phone);
  body.set('type', payment.type);
  body.set('instapayReference', payment.instapayReference);
  body.set('screenshot', payment.screenshot);
  return callApi(`/orders/${encodeURIComponent(orderNumber)}/payments`, {
    method: 'POST',
    body,
  });
}

export function chooseDelivery(
  { orderNumber, phone }: OrderLogin,
  choice: { deliveryMethod: DeliveryMethod; address?: string },
): Promise<TrackedOrder> {
  return postJson(`/orders/${encodeURIComponent(orderNumber)}/delivery`, {
    phone,
    ...choice,
  });
}

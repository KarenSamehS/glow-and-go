import { postJson } from './client.ts';

export type City = 'alexandria' | 'cairo';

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
    originalPriceAed: string;
    discountedPriceAed: string;
  }[];
}

/** Sending the same key again never makes a second order. */
export function placeOrder(
  order: OrderRequest,
  idempotencyKey: string,
): Promise<{ orderNumber: string }> {
  return postJson('/orders', order, { 'Idempotency-Key': idempotencyKey });
}

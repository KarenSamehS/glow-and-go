import type {
  City,
  DeliveryMethod,
  OrderStatus,
  PaymentType,
} from '../../api/orders.ts';
import { adminQuery } from '../queries.ts';
import { callAdmin, sendToAdmin } from '../session.ts';
import type { AddOrder } from './add-order-form.ts';

// The shapes of the API's admin answers. Its Swagger page explains each field.

export type RemovedReason = 'out_of_stock' | 'wrong' | 'damaged';
export type PaymentStatus = 'pending' | 'confirmed' | 'rejected';
export type OrderNeed =
  'price' | 'payment_check' | 'batch' | 'shein_order' | 'delivery';

export interface OrderSummary {
  id: number;
  orderNumber: string;
  status: OrderStatus;
  quoteExpired: boolean;
  paymentInReview: boolean;
  contactName: string;
  /** Null if the owner added the order without one. */
  contactPhone: string | null;
  city: City;
  deliveryMethod: DeliveryMethod | null;
  batch: { id: number; name: string } | null;
  /** The SHEIN cart the customer sent, or null if they sent single items. */
  cartUrl: string | null;
  estimatedItemsEgp: string | null;
  price: {
    itemsTotalEgp: string;
    deliveryFeeEgp: string | null;
    totalEgp: string;
    depositEgp: string;
    expiresAt: string;
  } | null;
  paidEgp: string;
  refundedEgp: string;
  /** Below zero is money owed to the customer. */
  balanceEgp: string | null;
  createdAt: string;
}

export interface OrderList {
  orders: OrderSummary[];
  page: number;
  pageSize: number;
  total: number;
}

export interface OrderItem {
  id: number;
  description: string | null;
  sheinUrl: string | null;
  size: string | null;
  color: string | null;
  quantity: number;
  isHeavy: boolean;
  /** Null until they are typed here, because customers send no prices. */
  originalPriceAed: string | null;
  discountedPriceAed: string | null;
  suggestedUnitPriceEgp: string | null;
  chargedPriceAed: string | null;
  unitPriceEgp: string | null;
  lineTotalEgp: string | null;
  heavySurchargeEgp: string;
  removedQuantity: number;
  removedReason: RemovedReason | null;
}

export interface OrderPayment {
  id: number;
  type: PaymentType;
  status: PaymentStatus;
  expectedEgp: string;
  confirmedEgp: string | null;
  /** Only on payments from when customers still typed it. */
  instapayReference: string | null;
  /** False for a payment that was recorded in the dashboard. */
  hasScreenshot: boolean;
  rejectNote: string | null;
  submittedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
}

export interface OrderRefund {
  id: number;
  orderItemId: number | null;
  amountEgp: string;
  reason: string;
  instapayReference: string;
  refundedBy: string;
  refundedAt: string;
}

export interface AdminOrder extends OrderSummary {
  address: string | null;
  courierFeeEgp: string | null;
  aedToEgp: string;
  discountLimitPercent: string;
  deliveredAt: string | null;
  items: OrderItem[];
  payments: OrderPayment[];
  refunds: OrderRefund[];
  history: {
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus;
    changedBy: string | null;
    note: string | null;
    at: string;
  }[];
}

export interface ConfirmPrice {
  items: {
    id: number;
    isHeavy: boolean;
    originalPriceAed?: string;
    discountedPriceAed?: string;
    /** Only for a heavy item. The others are calculated. */
    unitPriceEgp?: string;
    heavySurchargeEgp?: string;
  }[];
  discountLimitPercent: string;
}

export interface PricePreview {
  aedToEgp: string;
  /** Null for an item without SHEIN's price, as are then both totals. */
  items: {
    id: number;
    suggestedUnitPriceEgp: string | null;
    lineTotalEgp: string | null;
  }[];
  itemsTotalEgp: string | null;
  depositEgp: string | null;
}

export interface CartItem {
  description: string;
  sheinUrl?: string;
  size?: string;
  color?: string;
  quantity: number;
  originalPriceAed: string;
  discountedPriceAed: string;
}

export const orderList = (filters: URLSearchParams) =>
  adminQuery<OrderList>(`/admin/orders?${filters}`);
export const orderNeeds = () =>
  adminQuery<Record<OrderNeed, number>>('/admin/orders/needs');
export const oneOrder = (id: string) =>
  adminQuery<AdminOrder>(`/admin/orders/${encodeURIComponent(id)}`);

export const previewPrice = (id: number, prices: ConfirmPrice) =>
  sendToAdmin<PricePreview>(
    'POST',
    `/admin/orders/${id}/preview-price`,
    prices,
  );
export const confirmPrice = (id: number, prices: ConfirmPrice) =>
  sendToAdmin('POST', `/admin/orders/${id}/confirm-price`, prices);
export const changeStatus = (id: number, status: OrderStatus) =>
  sendToAdmin('POST', `/admin/orders/${id}/status`, { status });
/** Sends the order ahead. The customer pays everything when it arrives. */
export const skipDeposit = (id: number) =>
  sendToAdmin('POST', `/admin/orders/${id}/skip-deposit`);
/** Undoes `skipDeposit`. */
export const askForDeposit = (id: number) =>
  sendToAdmin('POST', `/admin/orders/${id}/ask-deposit`);
export const saveCartItems = (id: number, items: CartItem[]) =>
  sendToAdmin('PUT', `/admin/orders/${id}/cart-items`, { items });
export const changeOrder = (
  id: number,
  change: Partial<
    Pick<AdminOrder, 'contactName' | 'city'> & {
      contactPhone: string;
      deliveryMethod: DeliveryMethod;
      address: string;
      courierFeeEgp: string;
      batchId: number | null;
    }
  >,
) => sendToAdmin('PATCH', `/admin/orders/${id}`, change);
/** `removedQuantity` counts the pieces that were taken off before. */
export const removeItem = (
  id: number,
  itemId: number,
  removal: { removedQuantity: number; reason: RemovedReason },
) => sendToAdmin('POST', `/admin/orders/${id}/items/${itemId}/remove`, removal);
/** Sending the same key again never counts the money twice. */
export const recordPayment = (
  id: number,
  amountEgp: string,
  idempotencyKey: string,
) =>
  callAdmin<AdminOrder>(`/admin/orders/${id}/payments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify({ amountEgp }),
  });
export const recordRefund = (
  id: number,
  refund: { amountEgp: string; reason: string; instapayReference: string },
) => sendToAdmin('POST', `/admin/orders/${id}/refunds`, refund);
/** `evenIfPaid` says that the warning about the customer's money was shown. */
export const deleteOrder = (id: number, evenIfPaid: boolean) =>
  sendToAdmin(
    'DELETE',
    `/admin/orders/${id}${evenIfPaid ? '?evenIfPaid=true' : ''}`,
  );

/** The answer has the ids that were given, which the API never sees. */
export async function previewAddedPrice(
  { items, discountLimitPercent }: ConfirmPrice,
  quantities: number[],
): Promise<PricePreview> {
  const preview = await sendToAdmin<
    Omit<PricePreview, 'items'> & {
      items: Omit<PricePreview['items'][number], 'id'>[];
    }
  >('POST', '/admin/orders/preview-price', {
    items: items.map((item, index) => ({
      ...item,
      id: undefined,
      quantity: quantities[index],
    })),
    discountLimitPercent,
  });
  return {
    ...preview,
    items: preview.items.map((item, index) => ({
      ...item,
      id: items[index].id,
    })),
  };
}
/** Sending the same key again never adds a second order. */
export const addOrder = (order: AddOrder, idempotencyKey: string) =>
  callAdmin<AdminOrder>('/admin/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(order),
  });

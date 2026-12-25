import { adminQuery } from '../queries.ts';
import { sendToAdmin } from '../session.ts';
import type { RemovedReason } from '../orders/orders-api.ts';

// The shapes of the API's admin answers. Its Swagger page explains each field.

export type BatchStatus = 'open' | 'ordered' | 'arrived' | 'closed';

export interface Batch {
  id: number;
  name: string;
  /** A day such as "2027-01-10". */
  orderDate: string;
  status: BatchStatus;
  notes: string | null;
  orderCount: number;
}

export interface BatchItem {
  id: number;
  orderId: number;
  orderNumber: string;
  description: string | null;
  sheinUrl: string | null;
  cartUrl: string | null;
  size: string | null;
  color: string | null;
  quantity: number;
  removedQuantity: number;
  removedReason: RemovedReason | null;
  toldEgp: string;
  /** For all the pieces together. Null until it is typed. */
  paidAed: string | null;
}

export interface SheinOrder {
  id: number;
  reference: string | null;
  aedToEgp: string | null;
  items: BatchItem[];
  toldEgp: string;
  paidAed: string;
  paidEgp: string | null;
}

export interface BatchProfit {
  batch: { id: number; name: string };
  sheinOrders: SheinOrder[];
  itemsWithoutSheinOrder: BatchItem[];
  weightCharges: {
    id: number;
    amountEgp: string;
    note: string | null;
    createdAt: string;
  }[];
  toldEgp: string;
  paidEgp: string;
  weightEgp: string;
  profitEgp: string;
  /** False while something in `missing` is above 0. */
  isFinal: boolean;
  missing: {
    itemsWithoutSheinOrder: number;
    paidPrices: number;
    rates: number;
  };
}

export const batchList = () => adminQuery<Batch[]>('/admin/batches');
export const batchProfit = (id: number) =>
  adminQuery<BatchProfit>(`/admin/batches/${id}/profit`);

export const createBatch = (batch: { name: string; orderDate: string }) =>
  sendToAdmin<Batch>('POST', '/admin/batches', batch);
export const changeBatch = (
  id: number,
  change: Partial<Pick<Batch, 'name' | 'orderDate' | 'status' | 'notes'>>,
) => sendToAdmin('PATCH', `/admin/batches/${id}`, change);
export const addOrders = (id: number, orderIds: number[]) =>
  sendToAdmin('POST', `/admin/batches/${id}/orders`, { orderIds });

/** `null` empties a field. */
export interface SheinOrderDetails {
  reference: string | null;
  aedToEgp: string | null;
}
export const createSheinOrder = (batchId: number) =>
  sendToAdmin<BatchProfit>(
    'POST',
    `/admin/batches/${batchId}/shein-orders`,
    {},
  );
export const changeSheinOrder = (
  batchId: number,
  id: number,
  change: Partial<SheinOrderDetails>,
) =>
  sendToAdmin('PATCH', `/admin/batches/${batchId}/shein-orders/${id}`, change);
export const deleteSheinOrder = (batchId: number, id: number) =>
  sendToAdmin('DELETE', `/admin/batches/${batchId}/shein-orders/${id}`);
/** Puts items in, sets what was paid for them, or both. */
export const saveSheinItems = (
  batchId: number,
  id: number,
  items: { id: number; paidAed?: string | null }[],
) =>
  sendToAdmin('POST', `/admin/batches/${batchId}/shein-orders/${id}/items`, {
    items,
  });
export const takeSheinItemOut = (batchId: number, id: number, itemId: number) =>
  sendToAdmin(
    'DELETE',
    `/admin/batches/${batchId}/shein-orders/${id}/items/${itemId}`,
  );

/** Adds one each time it is sent. */
export const addWeightCharge = (
  batchId: number,
  charge: { amountEgp: string; note: string | null },
) => sendToAdmin('POST', `/admin/batches/${batchId}/weight-charges`, charge);
export const deleteWeightCharge = (batchId: number, id: number) =>
  sendToAdmin('DELETE', `/admin/batches/${batchId}/weight-charges/${id}`);

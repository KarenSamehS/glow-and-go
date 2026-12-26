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
  /** The same in EGP. Null until the rate is typed too. */
  paidEgp: string | null;
}

export interface BatchProfit {
  batch: { id: number; name: string };
  /** What 1 AED cost Karen. Null until it is typed. */
  aedToEgp: string | null;
  items: BatchItem[];
  weightCharges: {
    id: number;
    amountEgp: string;
    note: string | null;
    createdAt: string;
  }[];
  toldEgp: string;
  paidAed: string;
  paidEgp: string | null;
  weightEgp: string;
  profitEgp: string;
  /** False while something is missing, or the batch has no items. */
  isFinal: boolean;
  missing: { paidPrices: number; rate: boolean };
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

/** Its customer orders are kept. */
export const deleteBatch = (id: number) =>
  sendToAdmin('DELETE', `/admin/batches/${id}`);

/** What is left out stays as it is, and `null` empties it. */
export interface CostsChange {
  aedToEgp?: string | null;
  items?: { id: number; paidAed: string | null }[];
}
export const saveCosts = (batchId: number, change: CostsChange) =>
  sendToAdmin('PATCH', `/admin/batches/${batchId}/costs`, change);

/** Adds one each time it is sent. */
export const addWeightCharge = (
  batchId: number,
  charge: { amountEgp: string; note: string | null },
) => sendToAdmin('POST', `/admin/batches/${batchId}/weight-charges`, charge);
export const deleteWeightCharge = (batchId: number, id: number) =>
  sendToAdmin('DELETE', `/admin/batches/${batchId}/weight-charges/${id}`);

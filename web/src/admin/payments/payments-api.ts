import type { OrderPayment } from '../orders/orders-api.ts';
import { adminQuery } from '../queries.ts';
import { sendToAdmin } from '../session.ts';

export interface AdminPayment extends OrderPayment {
  order: {
    id: number;
    orderNumber: string;
    contactName: string;
    contactPhone: string | null;
  };
}

export interface PaymentList {
  /** The ones waiting to be checked first, then the newest first. */
  payments: AdminPayment[];
  page: number;
  pageSize: number;
  total: number;
}

export const paymentList = (page: string) =>
  adminQuery<PaymentList>(`/admin/payments?${new URLSearchParams({ page })}`);

/** The link works for a few minutes, so an old one is not kept. */
export const screenshot = (paymentId: number) => ({
  ...adminQuery<{ url: string }>(`/admin/payments/${paymentId}/screenshot`),
  staleTime: 60_000,
  gcTime: 60_000,
});

export const confirmPayment = (id: number, confirmedEgp: string) =>
  sendToAdmin('POST', `/admin/payments/${id}/confirm`, { confirmedEgp });
export const rejectPayment = (id: number, note: string) =>
  sendToAdmin('POST', `/admin/payments/${id}/reject`, { note });
/** Undoes a confirm or a reject. */
export const reopenPayment = (id: number) =>
  sendToAdmin('POST', `/admin/payments/${id}/reopen`, {});

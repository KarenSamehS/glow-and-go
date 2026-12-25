import type { PaymentStatus } from '../orders/orders-api.ts';
import type { PillLook } from '../parts/Pill.tsx';

export const PAYMENT_STATUS: Record<
  PaymentStatus,
  { label: string; look: PillLook }
> = {
  pending: { label: 'To check', look: 'waiting' },
  confirmed: { label: 'Confirmed', look: 'done' },
  rejected: { label: 'Rejected', look: 'over' },
};
export const PAYMENT_TYPE = { deposit: 'Deposit', balance: 'Balance' };

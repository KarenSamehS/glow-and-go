import type { PillLook } from '../parts/Pill.tsx';
import type { BatchItem, BatchStatus } from './batches-api.ts';

export const BATCH_STATUS: Record<
  BatchStatus,
  { label: string; look: PillLook }
> = {
  open: { label: 'Open', look: 'waiting' },
  ordered: { label: 'Ordered from SHEIN', look: 'blush' },
  arrived: { label: 'Arrived in Egypt', look: 'pink' },
  closed: { label: 'Closed', look: 'done' },
};

/** How many pieces to buy, without the ones that were taken off. */
export function piecesLeft(item: BatchItem) {
  return { ...item, quantity: item.quantity - item.removedQuantity };
}

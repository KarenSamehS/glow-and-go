import { cairoDay } from '../common/cairo-day';
import type { Prisma } from '../generated/prisma/client';
import type { OrderStatus } from '../generated/prisma/enums';

/** Any number that nothing else in the app locks. */
const JOINING_LOCK = 7_110_001;

/** The open batch that is ordered from SHEIN soonest, today included. */
export function findNextBatch(db: Prisma.TransactionClient) {
  return db.batch.findFirst({
    where: {
      status: 'open',
      orderDate: { gte: new Date(cairoDay(new Date())) },
    },
    orderBy: [{ orderDate: 'asc' }, { id: 'asc' }],
  });
}

/**
 * Puts an order whose deposit was just paid in the next batch. Without one, the
 * order waits for `joinWaitingOrders`. The caller has locked the order.
 */
export async function joinNextBatch(
  tx: Prisma.TransactionClient,
  orderId: number,
): Promise<void> {
  await holdJoining(tx);
  const batch = await findNextBatch(tx);
  if (batch) {
    await tx.order.update({
      where: { id: orderId },
      data: { batchId: batch.id },
    });
  }
}

/**
 * Makes a change that can give a new next batch, then puts every paid order
 * that has no batch in it. If the change deletes a batch, give its id: its
 * orders are then locked too, and the paid ones join the next batch.
 */
export async function joinWaitingOrders<T>(
  tx: Prisma.TransactionClient,
  changeBatch: () => Promise<T>,
  deletedBatchId: number | null = null,
): Promise<T> {
  await holdJoining(tx);
  // Orders are locked before batches everywhere, so requests never wait for
  // each other.
  const locked = await tx.$queryRaw<{ id: number; status: OrderStatus }[]>`
    SELECT id, status FROM orders
    WHERE (status = 'deposit_paid' AND batch_id IS NULL)
      OR batch_id = ${deletedBatchId}
    ORDER BY id FOR UPDATE`;
  const waiting = locked.filter(({ status }) => status === 'deposit_paid');
  const changed = await changeBatch();
  const batch = await findNextBatch(tx);
  if (batch && waiting.length > 0) {
    await tx.order.updateMany({
      where: { id: { in: waiting.map(({ id }) => id) } },
      data: { batchId: batch.id },
    });
  }
  return changed;
}

/**
 * One at a time, until the transaction ends. Otherwise a deposit confirmed
 * while a batch is being made could miss it, and wait for no reason.
 */
async function holdJoining(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${JOINING_LOCK}::bigint)`;
}

import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import type { OrderStatus } from '../generated/prisma/enums';

/** From "ordered" on, the batch says when the items were bought. */
const CAN_CHANGE_BATCH: OrderStatus[] = ['requested', 'quoted', 'deposit_paid'];

/**
 * Puts orders in an open batch, or takes them out of theirs with null. The
 * caller has locked the orders.
 */
export async function assignBatch(
  tx: Prisma.TransactionClient,
  orders: {
    id: number;
    orderNumber: string;
    status: OrderStatus;
    batchId: number | null;
  }[],
  batchId: number | null,
): Promise<void> {
  if (batchId !== null) {
    // Held until the end, so the batch cannot close at the same moment.
    await tx.$queryRaw`SELECT 1 FROM batches WHERE id = ${batchId} FOR SHARE`;
    const batch = await tx.batch.findUnique({ where: { id: batchId } });
    if (!batch)
      throw new NotFoundException('The order you chose does not exist.');
    if (batch.status !== 'open') {
      throw new ConflictException('The order you chose is no longer open.');
    }
  }
  const fixed = orders.filter(
    ({ status }) => !CAN_CHANGE_BATCH.includes(status),
  );
  if (fixed.length > 0) {
    const numbers = fixed.map(({ orderNumber }) => orderNumber).join(', ');
    throw new ConflictException(
      `Customer orders can move only before they are ordered from SHEIN: ${numbers}.`,
    );
  }
  // What was paid was at the rate of this batch, so it cannot move to another.
  const bought = await tx.order.findMany({
    where: {
      id: { in: orders.filter((o) => o.batchId !== batchId).map((o) => o.id) },
      items: { some: { paidAed: { not: null } } },
    },
    select: { orderNumber: true },
    orderBy: { id: 'asc' },
  });
  if (bought.length > 0) {
    const numbers = bought.map(({ orderNumber }) => orderNumber).join(', ');
    throw new ConflictException(
      `Empty what you paid for their items first: ${numbers}.`,
    );
  }
  await tx.order.updateMany({
    where: { id: { in: orders.map(({ id }) => id) } },
    data: { batchId },
  });
}

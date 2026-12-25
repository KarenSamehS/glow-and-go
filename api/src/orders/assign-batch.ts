import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import type { OrderStatus } from '../generated/prisma/enums';

/** From "ordered" on, the batch says which SHEIN order the items came in. */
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
    if (!batch) throw new NotFoundException('There is no batch with this id.');
    if (batch.status !== 'open') {
      throw new ConflictException('This batch is no longer open.');
    }
  }
  const fixed = orders.filter(
    ({ status }) => !CAN_CHANGE_BATCH.includes(status),
  );
  if (fixed.length > 0) {
    const numbers = fixed.map(({ orderNumber }) => orderNumber).join(', ');
    throw new ConflictException(
      `The batch can change only before the order is placed with SHEIN: ${numbers}.`,
    );
  }
  // A SHEIN order's items stay in its batch, or their costs would be lost.
  const bought = await tx.order.findMany({
    where: {
      id: { in: orders.filter((o) => o.batchId !== batchId).map((o) => o.id) },
      items: { some: { sheinOrderId: { not: null } } },
    },
    select: { orderNumber: true },
    orderBy: { id: 'asc' },
  });
  if (bought.length > 0) {
    const numbers = bought.map(({ orderNumber }) => orderNumber).join(', ');
    throw new ConflictException(
      `Take the items out of their SHEIN order first: ${numbers}.`,
    );
  }
  await tx.order.updateMany({
    where: { id: { in: orders.map(({ id }) => id) } },
    data: { batchId },
  });
}

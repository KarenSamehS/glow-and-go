import type { Prisma } from '../generated/prisma/client';
import type { OrderStatus } from '../generated/prisma/enums';

/**
 * Saves a new status and its line in the history. The caller has locked the
 * order and checked the move.
 */
export async function changeStatus(
  tx: Prisma.TransactionClient,
  order: { id: number; status: OrderStatus },
  to: OrderStatus,
  { adminId, note }: { adminId: number; note?: string },
): Promise<void> {
  await tx.order.update({
    where: { id: order.id },
    data: { status: to, deliveredAt: to === 'delivered' ? new Date() : null },
  });
  await tx.orderStatusHistory.create({
    data: {
      orderId: order.id,
      fromStatus: order.status,
      toStatus: to,
      changedById: adminId,
      note,
    },
  });
}

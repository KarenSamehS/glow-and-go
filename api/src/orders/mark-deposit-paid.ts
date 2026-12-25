import type { Decimal } from '../common/money';
import type { Prisma } from '../generated/prisma/client';
import type { OrderStatus } from '../generated/prisma/enums';
import { changeStatus } from './change-status';

/**
 * Moves a quoted order on once confirmed payments reach its deposit. The caller
 * has locked the order, and gives the amounts as they are now.
 */
export async function markDepositPaid(
  tx: Prisma.TransactionClient,
  order: {
    id: number;
    status: OrderStatus;
    depositEgp: Decimal | null;
    paidEgp: Decimal;
  },
  adminId: number,
): Promise<void> {
  if (
    order.status === 'quoted' &&
    order.depositEgp?.gt(0) &&
    order.paidEgp.gte(order.depositEgp)
  ) {
    await changeStatus(tx, order, 'deposit_paid', { adminId });
  }
}

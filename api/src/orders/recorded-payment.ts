import type { Decimal } from '../common/money';
import type { Prisma } from '../generated/prisma/client';
import type { PaymentType } from '../generated/prisma/enums';

/**
 * A payment that Karen typed in the dashboard, for money that came outside the
 * site. It is confirmed at once, because Karen saw the money first, and it has no
 * screenshot.
 */
export function recordedPayment({
  adminId,
  amountEgp,
  ...payment
}: {
  orderId: number;
  type: PaymentType;
  expectedEgp: Decimal;
  amountEgp: Decimal;
  idempotencyKey?: string;
  adminId: number;
}): Prisma.PaymentUncheckedCreateInput {
  return {
    ...payment,
    status: 'confirmed',
    confirmedEgp: amountEgp,
    reviewedById: adminId,
    reviewedAt: new Date(),
    history: {
      create: {
        toStatus: 'confirmed',
        changedById: adminId,
        note: 'Recorded in the dashboard',
      },
    },
  };
}

/**
 * Changes what an order's deposit is. Karen decides what is enough, so what is
 * recorded becomes the deposit, until it is undone. The caller has locked the
 * order.
 */
export async function setDeposit(
  tx: Prisma.TransactionClient,
  orderId: number,
  depositEgp: Decimal,
): Promise<void> {
  await tx.order.update({
    where: { id: orderId },
    data: { depositEgp },
  });
}

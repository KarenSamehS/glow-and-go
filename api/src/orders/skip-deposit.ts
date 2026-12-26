import { ConflictException } from '@nestjs/common';
import { Decimal } from '../common/money';
import type { Prisma } from '../generated/prisma/client';
import type { PricingService } from '../pricing/pricing.service';
import { changeStatus } from './change-status';
import type { LockedOrder } from './lock-order';
import { joinNextBatch } from './next-batch';
import { isQuoteExpired } from './payment-due';

/**
 * Lets a customer pay everything when the order arrives.
 *
 * There is no status of its own for this. The order counts as "deposit paid"
 * with a deposit of 0, so everything after it works as for any other order. The
 * caller has locked the order.
 */
export async function skipDeposit(
  tx: Prisma.TransactionClient,
  order: LockedOrder,
  adminId: number,
): Promise<void> {
  if (order.status !== 'quoted') {
    throw new ConflictException(
      'The deposit can be skipped only after the price is confirmed, and before it is paid.',
    );
  }
  refuseIfMoneyWasSent(order);
  if (isQuoteExpired(order, new Date())) {
    throw new ConflictException(
      'The price has expired. Confirm it again first.',
    );
  }
  if (!order.itemsTotalEgp?.gt(0)) {
    throw new ConflictException(
      'Every item was taken off this customer order.',
    );
  }
  await tx.order.update({
    where: { id: order.id },
    data: { depositEgp: new Decimal(0) },
  });
  await changeStatus(tx, order, 'deposit_paid', {
    adminId,
    note: 'No deposit needed',
  });
  if (order.batchId === null) await joinNextBatch(tx, order.id);
}

/**
 * Undoes skipDeposit until the order is placed with SHEIN. The time to pay is
 * still the one the customer was given, so the price may have expired by now.
 */
export async function askForDeposit(
  tx: Prisma.TransactionClient,
  order: LockedOrder,
  adminId: number,
  depositPercent: Decimal,
  pricing: PricingService,
): Promise<void> {
  if (
    order.status !== 'deposit_paid' ||
    !order.itemsTotalEgp ||
    !order.depositEgp?.isZero()
  ) {
    throw new ConflictException(
      'The deposit can be asked for again only if it was skipped, and before the customer order is placed with SHEIN.',
    );
  }
  refuseIfMoneyWasSent(order);
  await tx.order.update({
    where: { id: order.id },
    data: { depositEgp: pricing.deposit(order.itemsTotalEgp, depositPercent) },
  });
  await changeStatus(tx, order, 'quoted', {
    adminId,
    note: 'The deposit is needed after all',
  });
}

function refuseIfMoneyWasSent({ payments }: LockedOrder): void {
  if (payments.some(({ status }) => status !== 'rejected')) {
    throw new ConflictException(
      'The customer already sent a payment for this customer order.',
    );
  }
}

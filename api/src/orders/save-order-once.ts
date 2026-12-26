import { createHash } from 'node:crypto';
import { UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { newOrderNumber } from './order-number';

const ORDER_NUMBER_ATTEMPTS = 5;

interface SavedOrder {
  id: number;
  orderNumber: string;
}

/**
 * Saves a new order with a new order number. `save` must save everything or
 * nothing, because it runs again if the number is taken.
 *
 * A repeat with the same key saves nothing and returns the first order, even
 * if both arrive at the same moment: the database accepts each key once.
 */
export async function saveOrderOnce(
  prisma: PrismaService,
  idempotencyKey: string,
  request: object,
  save: (
    fields: Pick<
      Prisma.OrderUncheckedCreateInput,
      'orderNumber' | 'idempotencyKey' | 'requestHash'
    >,
  ) => Promise<SavedOrder>,
): Promise<SavedOrder> {
  const requestHash = createHash('sha256')
    .update(JSON.stringify(request))
    .digest('hex');
  for (let attempt = 1; ; attempt++) {
    try {
      return await save({
        orderNumber: newOrderNumber(),
        idempotencyKey,
        requestHash,
      });
    } catch (error) {
      // P2002 means a unique field is taken: the key or the order number.
      const isTaken =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002';
      if (!isTaken) throw error;
      const first = await findRepeated(prisma, idempotencyKey, requestHash);
      if (first) return first;
      if (attempt === ORDER_NUMBER_ATTEMPTS) throw error;
    }
  }
}

/** The order already saved with this key, or null if there is none. */
async function findRepeated(
  prisma: PrismaService,
  idempotencyKey: string,
  requestHash: string,
): Promise<SavedOrder | null> {
  const first = await prisma.order.findUnique({
    where: { idempotencyKey },
    select: { id: true, orderNumber: true, requestHash: true },
  });
  if (!first) return null;
  // Returning the first order here would hide that the new one was not saved.
  if (first.requestHash !== requestHash) {
    throw new UnprocessableEntityException(
      'This Idempotency-Key was already used for a different order.',
    );
  }
  return { id: first.id, orderNumber: first.orderNumber };
}

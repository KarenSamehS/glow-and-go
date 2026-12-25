import { NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';

/**
 * Reads an order and holds it until the transaction ends, so nothing else can
 * change its price, status, items or payments in between. Two clicks at the
 * same moment then happen one after the other, and the second sees what the
 * first did.
 *
 * Every change to an order must start with this or lockOrders.
 */
export async function lockOrder(tx: Prisma.TransactionClient, id: number) {
  await tx.$queryRaw`SELECT 1 FROM orders WHERE id = ${id} FOR UPDATE`;
  const order = await tx.order.findUnique({
    where: { id },
    include: {
      exchangeRate: true,
      items: { orderBy: { id: 'asc' } },
      payments: { orderBy: { id: 'asc' } },
      refunds: true,
    },
  });
  if (!order) throw new NotFoundException('There is no order with this id.');
  return order;
}

export type LockedOrder = Awaited<ReturnType<typeof lockOrder>>;

/** The same for several orders, without their items and payments. */
export async function lockOrders(tx: Prisma.TransactionClient, ids: number[]) {
  // Always lowest first, so two requests never wait for each other.
  await tx.$queryRaw`SELECT 1 FROM orders WHERE id = ANY(${ids}) ORDER BY id FOR UPDATE`;
  const orders = await tx.order.findMany({
    where: { id: { in: ids } },
    orderBy: { id: 'asc' },
  });
  if (orders.length < ids.length) {
    throw new NotFoundException('There is no order with one of these ids.');
  }
  return orders;
}

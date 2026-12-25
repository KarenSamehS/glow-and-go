import { Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { assignBatch } from '../orders/assign-batch';
import { lockOrders } from '../orders/lock-order';
import { joinWaitingOrders } from '../orders/next-batch';
import { PrismaService } from '../prisma/prisma.service';
import type {
  BatchDto,
  ChangeBatchDto,
  CreateBatchDto,
  ShoppingListDto,
} from './batches.dto';

const WITH_COUNT = {
  _count: { select: { orders: true } },
} satisfies Prisma.BatchInclude;

@Injectable()
export class BatchesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<BatchDto[]> {
    const batches = await this.prisma.batch.findMany({
      include: WITH_COUNT,
      orderBy: [{ orderDate: 'desc' }, { id: 'desc' }],
    });
    return batches.map(toDto);
  }

  /** Paid orders without a batch join the new one, if it is the next one. */
  async create(batch: CreateBatchDto): Promise<BatchDto> {
    const { id } = await this.prisma.$transaction((tx) =>
      joinWaitingOrders(tx, () =>
        tx.batch.create({
          data: { ...batch, orderDate: new Date(batch.orderDate) },
        }),
      ),
    );
    return toDto(await this.get(id));
  }

  async update(id: number, change: ChangeBatchDto): Promise<BatchDto> {
    await this.get(id);
    await this.prisma.$transaction((tx) => {
      const update = () =>
        tx.batch.update({
          where: { id },
          data: {
            ...change,
            orderDate: change.orderDate && new Date(change.orderDate),
          },
        });
      // Only these two can make it the next batch.
      return change.status || change.orderDate
        ? joinWaitingOrders(tx, update)
        : update();
    });
    return toDto(await this.get(id));
  }

  async addOrders(id: number, orderIds: number[]): Promise<BatchDto> {
    await this.get(id);
    const ids = [...new Set(orderIds)];
    await this.prisma.$transaction(async (tx) => {
      const orders = await lockOrders(tx, ids);
      await assignBatch(tx, orders, id);
    });
    return toDto(await this.get(id));
  }

  async shoppingList(id: number): Promise<ShoppingListDto> {
    const batch = await this.get(id);
    const orders = await this.prisma.order.findMany({
      where: { batchId: id, status: { not: 'cancelled' } },
      include: { items: { orderBy: { id: 'asc' } } },
      orderBy: { id: 'asc' },
    });
    const isPaid = ({ status }: { status: string }) =>
      status !== 'requested' && status !== 'quoted';

    const items = orders.filter(isPaid).flatMap((order) =>
      order.items
        .map((item) => ({
          orderNumber: order.orderNumber,
          orderStatus: order.status,
          description: item.description,
          sheinUrl: item.sheinUrl,
          cartUrl: order.cartUrl,
          size: item.size,
          color: item.color,
          quantity: item.quantity - item.removedQuantity,
        }))
        .filter(({ quantity }) => quantity > 0),
    );
    return {
      batch: { id, name: batch.name },
      items,
      totalPieces: items.reduce((total, { quantity }) => total + quantity, 0),
      ordersWithoutDeposit: orders
        .filter((order) => !isPaid(order))
        .map(({ orderNumber }) => orderNumber),
    };
  }

  private async get(id: number) {
    const batch = await this.prisma.batch.findUnique({
      where: { id },
      include: WITH_COUNT,
    });
    if (!batch) throw new NotFoundException('There is no batch with this id.');
    return batch;
  }
}

function toDto(
  batch: Prisma.BatchGetPayload<{ include: typeof WITH_COUNT }>,
): BatchDto {
  return {
    id: batch.id,
    name: batch.name,
    orderDate: batch.orderDate.toISOString().slice(0, 10),
    status: batch.status,
    notes: batch.notes,
    orderCount: batch._count.orders,
  };
}

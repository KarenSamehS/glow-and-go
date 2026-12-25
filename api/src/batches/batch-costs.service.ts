import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Decimal, formatMoney, moneyOrNull } from '../common/money';
import type { OrderItem, Prisma } from '../generated/prisma/client';
import type { OrderStatus } from '../generated/prisma/enums';
import { lockOrders } from '../orders/lock-order';
import { PrismaService } from '../prisma/prisma.service';
import type {
  BatchItemDto,
  BatchProfitDto,
  ChangeWeightChargeDto,
  CreateWeightChargeDto,
  SaveSheinOrderDto,
  SheinOrderItemDto,
} from './batch-costs.dto';
import { batchProfit } from './batch-profit';

/** Nothing is bought from SHEIN for an order in one of these. */
const NOT_BOUGHT: OrderStatus[] = ['requested', 'quoted', 'cancelled'];

const NO_BATCH = 'There is no batch with this id.';
const NO_SHEIN_ORDER = 'There is no such SHEIN order in this batch.';
const NO_ITEM = 'There is no such item in this SHEIN order.';
const NO_CHARGE = 'There is no such weight charge on this batch.';

/** What Karen paid for each batch, and what is left as profit. */
@Injectable()
export class BatchCostsService {
  constructor(private readonly prisma: PrismaService) {}

  async profit(batchId: number): Promise<BatchProfitDto> {
    const batch = await this.prisma.batch.findUnique({
      where: { id: batchId },
      include: {
        orders: {
          include: { items: { orderBy: { id: 'asc' } } },
          orderBy: { id: 'asc' },
        },
        sheinOrders: { orderBy: { id: 'asc' } },
        weightCharges: { orderBy: { id: 'asc' } },
      },
    });
    if (!batch) throw new NotFoundException(NO_BATCH);

    const items = batch.orders.flatMap((order) =>
      order.items
        // What is already in a SHEIN order was paid for, so it always counts.
        .filter(
          (item) =>
            item.sheinOrderId !== null || !NOT_BOUGHT.includes(order.status),
        )
        .map((item) => ({
          item,
          order,
          sheinOrderId: item.sheinOrderId,
          toldEgp:
            order.status === 'cancelled' || !item.lineTotalEgp
              ? new Decimal(0)
              : item.lineTotalEgp,
          paidAed: item.paidAed,
          wasBought: !isAllOutOfStock(item),
        })),
    );
    const result = batchProfit({
      items,
      sheinOrders: batch.sheinOrders,
      weightChargesEgp: batch.weightCharges.map((charge) => charge.amountEgp),
    });
    const itemsIn = (sheinOrderId: number | null) =>
      items.filter((item) => item.sheinOrderId === sheinOrderId);

    return {
      batch: { id: batch.id, name: batch.name },
      sheinOrders: batch.sheinOrders.map((sheinOrder, index) => {
        const { toldEgp, paidAed, paidEgp } = result.sheinOrders[index];
        return {
          id: sheinOrder.id,
          reference: sheinOrder.reference,
          aedToEgp: sheinOrder.aedToEgp?.toString() ?? null,
          items: itemsIn(sheinOrder.id).map(toItemDto),
          toldEgp: formatMoney(toldEgp),
          paidAed: formatMoney(paidAed),
          paidEgp: moneyOrNull(paidEgp),
        };
      }),
      itemsWithoutSheinOrder: itemsIn(null)
        .filter(({ wasBought }) => wasBought)
        .map(toItemDto),
      weightCharges: batch.weightCharges.map((charge) => ({
        id: charge.id,
        amountEgp: formatMoney(charge.amountEgp),
        note: charge.note,
        createdAt: charge.createdAt,
      })),
      toldEgp: formatMoney(result.toldEgp),
      paidEgp: formatMoney(result.paidEgp),
      weightEgp: formatMoney(result.weightEgp),
      profitEgp: formatMoney(result.profitEgp),
      isFinal: result.isFinal,
      missing: result.missing,
    };
  }

  async createSheinOrder(
    batchId: number,
    sheinOrder: SaveSheinOrderDto,
  ): Promise<void> {
    await this.checkBatch(batchId);
    await this.prisma.sheinOrder.create({ data: { ...sheinOrder, batchId } });
  }

  async updateSheinOrder(
    batchId: number,
    id: number,
    change: SaveSheinOrderDto,
  ): Promise<void> {
    const { count } = await this.prisma.sheinOrder.updateMany({
      where: { id, batchId },
      data: { reference: change.reference, aedToEgp: change.aedToEgp },
    });
    if (count === 0) throw new NotFoundException(NO_SHEIN_ORDER);
  }

  async deleteSheinOrder(batchId: number, id: number): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockSheinOrder(tx, batchId, id);
      if (await tx.orderItem.findFirst({ where: { sheinOrderId: id } })) {
        throw new ConflictException('Take its items out first.');
      }
      await tx.sheinOrder.delete({ where: { id } });
    });
  }

  async saveItems(
    batchId: number,
    sheinOrderId: number,
    changes: SheinOrderItemDto[],
  ): Promise<void> {
    const where = { id: { in: changes.map(({ id }) => id) } };
    const found = await this.prisma.orderItem.findMany({
      where,
      select: { orderId: true },
    });
    if (found.length < changes.length) {
      throw new NotFoundException('There is no item with one of these ids.');
    }
    await this.prisma.$transaction(async (tx) => {
      // Held until the end, so an order cannot leave the batch in between.
      const orders = await lockOrders(tx, [
        ...new Set(found.map(({ orderId }) => orderId)),
      ]);
      await lockSheinOrder(tx, batchId, sheinOrderId);
      const orderOf = new Map(orders.map((order) => [order.id, order]));
      for (const item of await tx.orderItem.findMany({ where })) {
        const order = orderOf.get(item.orderId)!;
        if (order.batchId !== batchId) {
          throw new ConflictException(
            `${order.orderNumber} is not in this batch.`,
          );
        }
        // One that was already bought can still be corrected.
        if (item.sheinOrderId === null && NOT_BOUGHT.includes(order.status)) {
          throw new ConflictException(
            `${order.orderNumber} has no paid deposit, or was cancelled.`,
          );
        }
      }
      for (const { id, paidAed } of changes) {
        await tx.orderItem.update({
          where: { id },
          data: { sheinOrderId, paidAed },
        });
      }
    });
  }

  async takeItemOut(
    batchId: number,
    sheinOrderId: number,
    itemId: number,
  ): Promise<void> {
    const { count } = await this.prisma.orderItem.updateMany({
      where: { id: itemId, sheinOrderId, sheinOrder: { batchId } },
      data: { sheinOrderId: null, paidAed: null },
    });
    if (count === 0) throw new NotFoundException(NO_ITEM);
  }

  async addWeightCharge(
    batchId: number,
    charge: CreateWeightChargeDto,
  ): Promise<void> {
    await this.checkBatch(batchId);
    await this.prisma.weightCharge.create({ data: { ...charge, batchId } });
  }

  async updateWeightCharge(
    batchId: number,
    id: number,
    change: ChangeWeightChargeDto,
  ): Promise<void> {
    const { count } = await this.prisma.weightCharge.updateMany({
      where: { id, batchId },
      data: { amountEgp: change.amountEgp, note: change.note },
    });
    if (count === 0) throw new NotFoundException(NO_CHARGE);
  }

  async deleteWeightCharge(batchId: number, id: number): Promise<void> {
    const { count } = await this.prisma.weightCharge.deleteMany({
      where: { id, batchId },
    });
    if (count === 0) throw new NotFoundException(NO_CHARGE);
  }

  private async checkBatch(id: number): Promise<void> {
    if (!(await this.prisma.batch.findUnique({ where: { id } }))) {
      throw new NotFoundException(NO_BATCH);
    }
  }
}

/** Holds a SHEIN order, so it is not deleted while items are put in it. */
async function lockSheinOrder(
  tx: Prisma.TransactionClient,
  batchId: number,
  id: number,
): Promise<void> {
  const found = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM shein_orders WHERE id = ${id} AND batch_id = ${batchId} FOR UPDATE`;
  if (found.length === 0) throw new NotFoundException(NO_SHEIN_ORDER);
}

function isAllOutOfStock(item: OrderItem): boolean {
  return (
    item.removedQuantity === item.quantity &&
    item.removedReason === 'out_of_stock'
  );
}

function toItemDto({
  item,
  order,
  toldEgp,
}: {
  item: OrderItem;
  order: { orderNumber: string; cartUrl: string | null };
  toldEgp: Decimal;
}): BatchItemDto {
  return {
    id: item.id,
    orderId: item.orderId,
    orderNumber: order.orderNumber,
    description: item.description,
    sheinUrl: item.sheinUrl,
    cartUrl: order.cartUrl,
    size: item.size,
    color: item.color,
    quantity: item.quantity,
    removedQuantity: item.removedQuantity,
    removedReason: item.removedReason,
    toldEgp: formatMoney(toldEgp),
    paidAed: moneyOrNull(item.paidAed),
  };
}

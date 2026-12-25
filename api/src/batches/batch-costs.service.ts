import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Decimal, formatMoney, moneyOrNull } from '../common/money';
import type { OrderItem } from '../generated/prisma/client';
import type { OrderStatus } from '../generated/prisma/enums';
import { lockOrders } from '../orders/lock-order';
import { PrismaService } from '../prisma/prisma.service';
import type {
  BatchItemDto,
  BatchProfitDto,
  ChangeWeightChargeDto,
  CreateWeightChargeDto,
  SaveCostsDto,
} from './batch-costs.dto';
import { batchProfit } from './batch-profit';

/** Nothing is bought from SHEIN for an order in one of these. */
const NOT_BOUGHT: OrderStatus[] = ['requested', 'quoted', 'cancelled'];

const NO_BATCH = 'There is no batch with this id.';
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
        weightCharges: { orderBy: { id: 'asc' } },
      },
    });
    if (!batch) throw new NotFoundException(NO_BATCH);

    const items = batch.orders.flatMap((order) =>
      order.items
        // What has a paid price always counts. The rest counts if there is
        // something to buy.
        .filter(
          (item) =>
            item.paidAed !== null ||
            (!NOT_BOUGHT.includes(order.status) && !isAllOutOfStock(item)),
        )
        .map((item) => ({
          item,
          order,
          toldEgp:
            order.status === 'cancelled' || !item.lineTotalEgp
              ? new Decimal(0)
              : item.lineTotalEgp,
          paidAed: item.paidAed,
        })),
    );
    const result = batchProfit({
      items,
      aedToEgp: batch.aedToEgp,
      weightChargesEgp: batch.weightCharges.map((charge) => charge.amountEgp),
    });

    return {
      batch: { id: batch.id, name: batch.name },
      aedToEgp: batch.aedToEgp?.toString() ?? null,
      items: items.map((item, index) =>
        toItemDto({ ...item, paidEgp: result.itemsPaidEgp[index] }),
      ),
      weightCharges: batch.weightCharges.map((charge) => ({
        id: charge.id,
        amountEgp: formatMoney(charge.amountEgp),
        note: charge.note,
        createdAt: charge.createdAt,
      })),
      toldEgp: formatMoney(result.toldEgp),
      paidAed: formatMoney(result.paidAed),
      paidEgp: moneyOrNull(result.paidEgp),
      weightEgp: formatMoney(result.weightEgp),
      profitEgp: formatMoney(result.profitEgp),
      isFinal: result.isFinal,
      missing: result.missing,
    };
  }

  async saveCosts(
    batchId: number,
    { aedToEgp, items = [] }: SaveCostsDto,
  ): Promise<void> {
    await this.checkBatch(batchId);
    const where = { id: { in: items.map(({ id }) => id) } };
    const found = await this.prisma.orderItem.findMany({
      where,
      select: { orderId: true },
    });
    if (found.length < items.length) {
      throw new NotFoundException('There is no item with one of these ids.');
    }
    await this.prisma.$transaction(async (tx) => {
      // Held until the end, so an order cannot leave the batch in between.
      const orders = await lockOrders(tx, [
        ...new Set(found.map(({ orderId }) => orderId)),
      ]);
      const orderOf = new Map(orders.map((order) => [order.id, order]));
      for (const item of await tx.orderItem.findMany({ where })) {
        const order = orderOf.get(item.orderId)!;
        if (order.batchId !== batchId) {
          throw new ConflictException(
            `${order.orderNumber} is not in this batch.`,
          );
        }
        // One that was already bought can still be corrected.
        if (item.paidAed === null && NOT_BOUGHT.includes(order.status)) {
          throw new ConflictException(
            `${order.orderNumber} has no paid deposit, or was cancelled.`,
          );
        }
      }
      for (const { id, paidAed } of items) {
        await tx.orderItem.update({ where: { id }, data: { paidAed } });
      }
      await tx.batch.update({ where: { id: batchId }, data: { aedToEgp } });
    });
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
  paidEgp,
}: {
  item: OrderItem;
  order: { orderNumber: string; cartUrl: string | null };
  toldEgp: Decimal;
  paidEgp: Decimal | null;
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
    paidEgp: moneyOrNull(paidEgp),
  };
}

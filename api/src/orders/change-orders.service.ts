import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Decimal } from '../common/money';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { Prisma } from '../generated/prisma/client';
import type { OrderStatus, RemovedReason } from '../generated/prisma/enums';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { assignBatch } from './assign-batch';
import type {
  ChangeDeliveryDto,
  ChangeOrderDto,
  ChangeStatusDto,
  ConfirmItemPriceDto,
  ConfirmPriceDto,
  RemoveItemDto,
} from './change-order.dto';
import { changeStatus } from './change-status';
import { type LockedOrder, lockOrder } from './lock-order';
import { getOrderAmounts } from './order-amounts';
import { isQuoteExpired } from './payment-due';
import { whyCannotMove } from './status-moves';

const HOUR = 60 * 60 * 1000;

const BEFORE_DELIVERED: OrderStatus[] = [
  'requested',
  'quoted',
  'deposit_paid',
  'ordered',
  'arrived',
  'out_for_delivery',
  'ready_for_pickup',
];
const ONCE_ARRIVED: OrderStatus[] = [
  'arrived',
  'out_for_delivery',
  'ready_for_pickup',
  'delivered',
];
/** When each reason to take an item off an order can happen. */
const CAN_REMOVE: Record<RemovedReason, OrderStatus[]> = {
  out_of_stock: BEFORE_DELIVERED,
  wrong: ONCE_ARRIVED,
  damaged: ONCE_ARRIVED,
};

/** Everything Karen changes on an order, apart from its payments. */
@Injectable()
export class ChangeOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly settings: SettingsService,
  ) {}

  /** Corrects the contact details, the delivery or the batch. */
  async update(id: number, change: ChangeOrderDto): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, id);
      const delivery = newDelivery(order, change);
      const feeMayChange =
        delivery.city !== order.city ||
        delivery.deliveryMethod !== order.deliveryMethod;
      if (feeMayChange && order.status !== 'requested') {
        throw new ConflictException(
          'The delivery fee depends on the city and delivery method. To change them, confirm the price again.',
        );
      }
      await tx.order.update({
        where: { id },
        data: {
          ...delivery,
          contactName: change.contactName,
          contactPhone: change.contactPhone,
        },
      });
      if (change.batchId !== undefined && change.batchId !== order.batchId) {
        await assignBatch(tx, [order], change.batchId);
      }
    });
  }

  /**
   * Sets the final price and starts the time to pay the deposit.
   *
   * The order keeps the exchange rate it already has, unless its last quote
   * ran out. Then it is priced at today's.
   */
  async confirmPrice(
    id: number,
    body: ConfirmPriceDto,
    adminId: number,
  ): Promise<void> {
    const [{ depositPercent }, quoteHours, currentRate] = await Promise.all([
      this.settings.getPricing(),
      this.settings.getQuoteHours(),
      this.exchangeRates.getCurrent(),
    ]);
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, id);
      if (order.status !== 'requested' && order.status !== 'quoted') {
        throw new ConflictException(
          'The price can be confirmed only before the deposit is paid.',
        );
      }
      if (order.payments.some(({ status }) => status !== 'rejected')) {
        throw new ConflictException(
          'The customer already sent a payment for this price.',
        );
      }
      if (order.items.every((item) => item.removedQuantity === item.quantity)) {
        throw new ConflictException('Every item was taken off this order.');
      }

      const now = new Date();
      const rate = isQuoteExpired(order, now)
        ? currentRate
        : await tx.exchangeRate.findUniqueOrThrow({
            where: { id: order.exchangeRateId },
          });
      const discountLimitPercent = body.discountLimitPercent
        ? new Decimal(body.discountLimitPercent)
        : order.discountLimitPercent;

      const lineTotalsEgp: Decimal[] = [];
      for (const [item, price] of matchItems(order.items, body.items)) {
        const originalPriceAed = new Decimal(
          price.originalPriceAed ?? item.originalPriceAed,
        );
        const discountedPriceAed = new Decimal(
          price.discountedPriceAed ?? item.discountedPriceAed,
        );
        const calculated = this.pricing.itemPrice({
          originalPriceAed,
          discountedPriceAed,
          discountLimitPercent,
          aedToEgp: rate.aedToEgp,
        });
        const unitPriceEgp = price.unitPriceEgp
          ? new Decimal(price.unitPriceEgp)
          : calculated.unitPriceEgp;
        const heavySurchargeEgp = new Decimal(price.heavySurchargeEgp ?? 0);
        const lineTotalEgp = this.pricing.lineTotal({
          unitPriceEgp,
          heavySurchargeEgp,
          quantity: item.quantity - item.removedQuantity,
        });
        lineTotalsEgp.push(lineTotalEgp);
        await tx.orderItem.update({
          where: { id: item.id },
          data: {
            isHeavy: price.isHeavy,
            originalPriceAed,
            discountedPriceAed,
            chargedPriceAed: calculated.chargedPriceAed,
            unitPriceEgp,
            heavySurchargeEgp,
            lineTotalEgp,
          },
        });
      }

      const delivery = newDelivery(order, body.delivery ?? {});
      const deliveryFeeEgp = new Decimal(body.deliveryFeeEgp);
      if (delivery.deliveryMethod === 'pickup' && !deliveryFeeEgp.isZero()) {
        throw new BadRequestException('Pickup is free: the fee must be 0.');
      }
      const itemsTotalEgp = this.pricing.itemsTotal(lineTotalsEgp);
      await tx.order.update({
        where: { id },
        data: {
          ...delivery,
          exchangeRateId: rate.id,
          discountLimitPercent,
          itemsTotalEgp,
          deliveryFeeEgp,
          totalEgp: this.pricing.total(itemsTotalEgp, deliveryFeeEgp),
          depositEgp: this.pricing.deposit(itemsTotalEgp, depositPercent),
          quotedAt: now,
          quoteExpiresAt: new Date(now.getTime() + quoteHours * HOUR),
        },
      });
      await changeStatus(tx, order, 'quoted', { adminId, note: body.note });
    });
  }

  async changeStatus(
    id: number,
    { status, note }: ChangeStatusDto,
    adminId: number,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, id);
      const amounts = getOrderAmounts(order, this.pricing, new Date());
      const problem = whyCannotMove(
        {
          status: order.status,
          deliveryMethod: order.deliveryMethod,
          batchId: order.batchId,
          balanceEgp: amounts.balanceEgp,
          paymentInReview: amounts.paymentInReview,
          hasConfirmedPayment: order.payments.some(
            (payment) => payment.status === 'confirmed',
          ),
          everyItemOutOfStock: order.items.every(
            (item) =>
              item.removedQuantity === item.quantity &&
              item.removedReason === 'out_of_stock',
          ),
        },
        status,
      );
      if (problem) throw new ConflictException(problem);
      await changeStatus(tx, order, status, { adminId, note });
    });
  }

  /**
   * Takes pieces off an order and works out its total again. A deposit that is
   * already paid stays as it was, so the difference comes off the balance.
   */
  async removeItem(
    id: number,
    itemId: number,
    { removedQuantity, reason }: RemoveItemDto,
    adminId: number,
  ): Promise<void> {
    const { depositPercent } = await this.settings.getPricing();
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, id);
      const item = order.items.find((item) => item.id === itemId);
      if (!item) {
        throw new NotFoundException('There is no such item on this order.');
      }
      if (!CAN_REMOVE[reason].includes(order.status)) {
        throw new ConflictException(
          reason === 'out_of_stock'
            ? 'An item can be out of stock only before the order is delivered.'
            : 'An item can be wrong or damaged only once the order has arrived.',
        );
      }
      if (order.payments.some(({ status }) => status === 'pending')) {
        throw new ConflictException(
          'A payment is waiting. Confirm or reject it first.',
        );
      }
      if (removedQuantity > item.quantity) {
        throw new BadRequestException(
          `The order has only ${item.quantity} of this item.`,
        );
      }
      if (removedQuantity < item.removedQuantity) {
        throw new ConflictException(
          `${item.removedQuantity} of this item were already taken off.`,
        );
      }
      // The same request again: it is already done.
      if (removedQuantity === item.removedQuantity) return;

      const lineTotalEgp =
        item.unitPriceEgp &&
        this.pricing.lineTotal({
          unitPriceEgp: item.unitPriceEgp,
          heavySurchargeEgp: item.heavySurchargeEgp,
          quantity: item.quantity - removedQuantity,
        });
      await tx.orderItem.update({
        where: { id: itemId },
        data: { removedQuantity, removedReason: reason, lineTotalEgp },
      });
      // Before the price is confirmed there is no total to work out again.
      if (order.deliveryFeeEgp === null) return;

      const itemsTotalEgp = this.pricing.itemsTotal(
        order.items.map((other) =>
          other.id === itemId
            ? (lineTotalEgp ?? new Decimal(0))
            : (other.lineTotalEgp ?? new Decimal(0)),
        ),
      );
      const depositEgp =
        order.status === 'quoted'
          ? this.pricing.deposit(itemsTotalEgp, depositPercent)
          : order.depositEgp;
      await tx.order.update({
        where: { id },
        data: {
          itemsTotalEgp,
          totalEgp: this.pricing.total(itemsTotalEgp, order.deliveryFeeEgp),
          depositEgp,
        },
      });
      await this.markDepositPaid(tx, { ...order, depositEgp }, adminId);
    });
  }

  /** Moves a quoted order on once confirmed payments reach its deposit. */
  private async markDepositPaid(
    tx: Prisma.TransactionClient,
    order: LockedOrder,
    adminId: number,
  ): Promise<void> {
    const { paidEgp } = getOrderAmounts(order, this.pricing, new Date());
    if (
      order.status === 'quoted' &&
      order.depositEgp?.gt(0) &&
      paidEgp.gte(order.depositEgp)
    ) {
      await changeStatus(tx, order, 'deposit_paid', { adminId });
    }
  }
}

/** The delivery after a change. Only a courier needs an address. */
function newDelivery(
  order: Pick<LockedOrder, 'city' | 'deliveryMethod' | 'address'>,
  change: ChangeDeliveryDto,
) {
  const city = change.city ?? order.city;
  const deliveryMethod = change.deliveryMethod ?? order.deliveryMethod;
  if (deliveryMethod === 'pickup') {
    if (change.address !== undefined) {
      throw new BadRequestException('Pickup has no address.');
    }
    return { city, deliveryMethod, address: null };
  }
  const address = change.address ?? order.address;
  if (address === null) {
    throw new BadRequestException('A courier needs an address.');
  }
  return { city, deliveryMethod, address };
}

/** Pairs each item with its price. Every item must have exactly one. */
function matchItems(
  items: LockedOrder['items'],
  prices: ConfirmItemPriceDto[],
): [LockedOrder['items'][number], ConfirmItemPriceDto][] {
  const byId = new Map(prices.map((price) => [price.id, price]));
  if (prices.length !== items.length) {
    throw new BadRequestException('Send every item of the order, once.');
  }
  return items.map((item) => {
    const price = byId.get(item.id);
    if (!price) {
      throw new BadRequestException('Send every item of the order, once.');
    }
    const isPricedByHand =
      price.unitPriceEgp !== undefined || Number(price.heavySurchargeEgp) > 0;
    if (!price.isHeavy && isPricedByHand) {
      throw new BadRequestException(
        'Only heavy items take a typed price or a surcharge.',
      );
    }
    return [item, price];
  });
}

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Decimal, moneyOrNull } from '../common/money';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { OrderStatus, RemovedReason } from '../generated/prisma/enums';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { assignBatch } from './assign-batch';
import type {
  CartItemDto,
  ChangeOrderDto,
  ChangeStatusDto,
  ConfirmPriceDto,
  PricePreviewDto,
  RemoveItemDto,
} from './change-order.dto';
import { changeDelivery } from './change-delivery';
import { changeStatus } from './change-status';
import { type LockedOrder, lockOrder } from './lock-order';
import { markDepositPaid } from './mark-deposit-paid';
import { getOrderAmounts } from './order-amounts';
import { isQuoteExpired } from './payment-due';
import { priceItems } from './price-items';
import { askForDeposit, skipDeposit } from './skip-deposit';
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
    const { alexandriaFeeEgp } = await this.settings.getPricing();
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, id);
      await tx.order.update({
        where: { id },
        data: {
          ...changeDelivery(order, change, alexandriaFeeEgp, this.pricing),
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
   * Saves the items Karen found in the customer's SHEIN cart, in place of the
   * ones saved before.
   *
   * A price that was already confirmed was for the old list. So it is taken
   * back, and the customer cannot pay until Karen confirms the new one.
   */
  async saveCartItems(
    id: number,
    items: CartItemDto[],
    adminId: number,
  ): Promise<void> {
    const currentRate = await this.exchangeRates.getCurrent();
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, id);
      if (order.cartUrl === null) {
        throw new ConflictException(
          'This customer order was not sent as a cart.',
        );
      }
      checkPriceCanChange(order);

      // The same rate that confirming the price would use.
      const rate = isQuoteExpired(order, new Date())
        ? currentRate
        : order.exchangeRate;
      await tx.orderItem.deleteMany({ where: { orderId: id } });
      await tx.order.update({
        where: { id },
        data: {
          items: {
            create: items.map((item) => ({
              source: 'shein_link' as const,
              description: item.description,
              sheinUrl: item.sheinUrl,
              size: item.size,
              color: item.color,
              quantity: item.quantity,
              originalPriceAed: item.originalPriceAed,
              discountedPriceAed: item.discountedPriceAed,
            })),
          },
          exchangeRateId: rate.id,
          estimatedItemsEgp: this.pricing.suggestedItemsTotal(items, {
            discountLimitPercent: order.discountLimitPercent,
            aedToEgp: rate.aedToEgp,
          }),
          itemsTotalEgp: null,
          totalEgp: null,
          depositEgp: null,
          quotedAt: null,
          quoteExpiresAt: null,
        },
      });
      if (order.status === 'quoted') {
        await changeStatus(tx, order, 'requested', {
          adminId,
          note: 'The items of the cart were changed.',
        });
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
      checkPriceCanChange(order);
      if (order.items.length === 0) {
        throw new ConflictException('Enter the items of the cart first.');
      }
      if (order.items.every((item) => item.removedQuantity === item.quantity)) {
        throw new ConflictException(
          'Every item was taken off this customer order.',
        );
      }

      const now = new Date();
      const rate = isQuoteExpired(order, now)
        ? currentRate
        : order.exchangeRate;
      const { discountLimitPercent, items, totals } = priceItems(
        order,
        body,
        rate.aedToEgp,
        depositPercent,
        this.pricing,
      );
      if (!totals) {
        throw new BadRequestException("Type SHEIN's price of every item.");
      }
      const { itemsTotalEgp, depositEgp } = totals;
      for (const { id, prices } of items) {
        await tx.orderItem.update({ where: { id }, data: prices });
      }
      await tx.order.update({
        where: { id },
        data: {
          exchangeRateId: rate.id,
          discountLimitPercent,
          itemsTotalEgp,
          // The delivery fee joins the total later, when the customer chooses.
          totalEgp: itemsTotalEgp,
          depositEgp,
          quotedAt: now,
          quoteExpiresAt: new Date(now.getTime() + quoteHours * HOUR),
        },
      });
      await changeStatus(tx, order, 'quoted', { adminId, note: body.note });
    });
  }

  /** What confirming these prices now would come to. Nothing is saved. */
  async previewPrice(
    id: number,
    body: ConfirmPriceDto,
  ): Promise<PricePreviewDto> {
    const [{ depositPercent }, currentRate, order] = await Promise.all([
      this.settings.getPricing(),
      this.exchangeRates.getCurrent(),
      this.prisma.order.findUnique({
        where: { id },
        include: {
          exchangeRate: true,
          items: { orderBy: { id: 'asc' } },
          payments: { select: { status: true } },
        },
      }),
    ]);
    if (!order) throw new NotFoundException('There is no order with this id.');
    const { aedToEgp } = isQuoteExpired(order, new Date())
      ? currentRate
      : order.exchangeRate;
    const priced = priceItems(
      order,
      body,
      aedToEgp,
      depositPercent,
      this.pricing,
    );
    return {
      aedToEgp: aedToEgp.toString(),
      items: priced.items.map(({ id, suggestedUnitPriceEgp, prices }) => ({
        id,
        suggestedUnitPriceEgp: moneyOrNull(suggestedUnitPriceEgp),
        lineTotalEgp: moneyOrNull(prices.lineTotalEgp),
      })),
      itemsTotalEgp: moneyOrNull(priced.totals?.itemsTotalEgp ?? null),
      depositEgp: moneyOrNull(priced.totals?.depositEgp ?? null),
    };
  }

  /** For a customer who pays everything when the order arrives. */
  async skipDeposit(id: number, adminId: number): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await skipDeposit(tx, await lockOrder(tx, id), adminId);
    });
  }

  /** Undoes skipDeposit. */
  async askForDeposit(id: number, adminId: number): Promise<void> {
    const { depositPercent } = await this.settings.getPricing();
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, id);
      await askForDeposit(tx, order, adminId, depositPercent, this.pricing);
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
        throw new NotFoundException(
          'There is no such item on this customer order.',
        );
      }
      if (!CAN_REMOVE[reason].includes(order.status)) {
        throw new ConflictException(
          reason === 'out_of_stock'
            ? 'An item can be out of stock only before the customer order is delivered.'
            : 'An item can be wrong or damaged only once the customer order has arrived.',
        );
      }
      if (order.payments.some(({ status }) => status === 'pending')) {
        throw new ConflictException(
          'A payment is waiting. Confirm or reject it first.',
        );
      }
      if (removedQuantity > item.quantity) {
        throw new BadRequestException(
          `The customer order has only ${item.quantity} of this item.`,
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
      if (order.itemsTotalEgp === null) return;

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
          totalEgp: this.pricing.total(
            itemsTotalEgp,
            order.deliveryFeeEgp ?? new Decimal(0),
          ),
          depositEgp,
        },
      });
      const { paidEgp } = getOrderAmounts(order, this.pricing, new Date());
      await markDepositPaid(tx, { ...order, depositEgp, paidEgp }, adminId);
    });
  }
}

/** Once the customer has sent money for a price, it stays as it is. */
function checkPriceCanChange(order: LockedOrder): void {
  if (order.status !== 'requested' && order.status !== 'quoted') {
    throw new ConflictException(
      'Items and prices can change only before the deposit is paid.',
    );
  }
  if (order.payments.some(({ status }) => status !== 'rejected')) {
    throw new ConflictException(
      'The customer already sent a payment for this price.',
    );
  }
}

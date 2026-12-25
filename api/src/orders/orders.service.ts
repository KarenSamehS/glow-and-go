import { createHash } from 'node:crypto';
import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service';
import { type Decimal, formatMoney, moneyOrNull } from '../common/money';
import { Prisma } from '../generated/prisma/client';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { QuotesService } from '../quotes/quotes.service';
import { SettingsService } from '../settings/settings.service';
import type { CreatedOrderDto, CreateOrderDto } from './create-order.dto';
import { confirmedPrice } from './confirmed-price';
import { findCustomerOrder } from './find-customer-order';
import { hasUnpricedItems } from './has-unpriced-items';
import { getOrderAmounts } from './order-amounts';
import { newOrderNumber } from './order-number';
import { getPaymentDue } from './payment-due';
import type { TrackedOrderDto, TrackOrderDto } from './track-order.dto';

const ORDER_NUMBER_ATTEMPTS = 5;

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly quotes: QuotesService,
    private readonly settings: SettingsService,
    private readonly alerts: AlertsService,
  ) {}

  /**
   * Saves a request. Karen confirms its real price later.
   *
   * A repeat with the same key saves nothing and returns the first order, even
   * if both arrive at the same moment: the database accepts each key once.
   */
  async create(
    order: CreateOrderDto,
    idempotencyKey: string,
  ): Promise<CreatedOrderDto> {
    const requestHash = createHash('sha256')
      .update(JSON.stringify(order))
      .digest('hex');
    const { rate, settings, itemsTotalEgp } = await this.quotes.priceItems(
      order.items,
    );
    const data = {
      idempotencyKey,
      requestHash,
      contactName: order.contactName,
      contactPhone: order.contactPhone,
      city: order.city,
      address: order.deliveryMethod === 'pickup' ? null : order.address,
      deliveryMethod: order.deliveryMethod,
      exchangeRateId: rate.id,
      discountLimitPercent: settings.discountLimitPercent,
      estimatedItemsEgp: itemsTotalEgp,
      items: {
        create: order.items.map((item) => ({
          source: 'shein_link' as const,
          sheinUrl: item.sheinUrl,
          size: item.size,
          color: item.color,
          quantity: item.quantity,
          isHeavy: item.isHeavy,
          originalPriceAed: item.originalPriceAed,
          discountedPriceAed: item.discountedPriceAed,
        })),
      },
      statusHistory: { create: { toStatus: 'requested' as const } },
    };

    for (let attempt = 1; ; attempt++) {
      try {
        // One create, so the order, its items, history and alert are saved
        // together or not at all.
        const orderNumber = newOrderNumber();
        await this.prisma.order.create({
          data: {
            ...data,
            orderNumber,
            emailAlerts: {
              create: this.newOrderAlert(orderNumber, order, itemsTotalEgp),
            },
          },
          select: { id: true },
        });
        void this.alerts.wake();
        return { orderNumber };
      } catch (error) {
        // P2002 means a unique field is taken: the key or the order number.
        const isTaken =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002';
        if (!isTaken) throw error;
        const first = await this.findRepeated(idempotencyKey, requestHash);
        if (first) return first;
        if (attempt === ORDER_NUMBER_ATTEMPTS) throw error;
      }
    }
  }

  private newOrderAlert(
    orderNumber: string,
    { items }: CreateOrderDto,
    itemsTotalEgp: Decimal | null,
  ) {
    const pieces = items.reduce((total, item) => total + item.quantity, 0);
    const lines = [
      `${orderNumber} is waiting for its price.`,
      `${pieces} ${pieces === 1 ? 'piece' : 'pieces'}.`,
      itemsTotalEgp
        ? `Estimate: ${formatMoney(itemsTotalEgp)} EGP, without delivery.`
        : 'No estimate: every item is heavy.',
    ];
    if (itemsTotalEgp && items.some(({ isHeavy }) => isHeavy)) {
      lines.push('Some items are heavy and not in the estimate.');
    }
    return this.alerts.newAlert(`New order ${orderNumber}`, lines.join('\n'));
  }

  /** The order already saved with this key, or null if there is none. */
  private async findRepeated(
    idempotencyKey: string,
    requestHash: string,
  ): Promise<CreatedOrderDto | null> {
    const first = await this.prisma.order.findUnique({
      where: { idempotencyKey },
      select: { orderNumber: true, requestHash: true },
    });
    if (!first) return null;
    // Returning the first order here would hide that the new one was not saved.
    if (first.requestHash !== requestHash) {
      throw new UnprocessableEntityException(
        'This Idempotency-Key was already used for a different order.',
      );
    }
    return { orderNumber: first.orderNumber };
  }

  /** What a customer may see of an order: never the name, address or rate. */
  async track({ orderNumber, phone }: TrackOrderDto): Promise<TrackedOrderDto> {
    const order = await findCustomerOrder(this.prisma, orderNumber, phone);
    const lastPayment = order.payments.at(-1);
    const { quoteExpired, paymentInReview, paidEgp, refundedEgp, balanceEgp } =
      getOrderAmounts(order, this.pricing, new Date());
    const due = getPaymentDue({
      status: order.status,
      quoteExpired,
      paymentInReview,
      depositEgp: order.depositEgp,
      paidEgp,
      balanceEgp,
    });

    return {
      orderNumber: order.orderNumber,
      status: order.status,
      quoteExpired,
      timeline: order.statusHistory.map((entry) => ({
        status: entry.toStatus,
        at: entry.createdAt,
      })),
      estimatedItemsEgp: moneyOrNull(order.estimatedItemsEgp),
      hasUnpricedItems: hasUnpricedItems(order.items),
      price: confirmedPrice(order),
      paidEgp: formatMoney(paidEgp),
      refundedEgp: formatMoney(refundedEgp),
      balanceEgp: moneyOrNull(balanceEgp),
      paymentInReview,
      rejectedPayment:
        lastPayment?.status === 'rejected'
          ? { type: lastPayment.type, note: lastPayment.rejectNote }
          : null,
      paymentDue: due && {
        type: due.type,
        amountEgp: formatMoney(due.amountEgp),
        instapayAddress: await this.settings.getInstapayAddress(),
      },
    };
  }
}

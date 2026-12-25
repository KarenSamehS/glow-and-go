import { Injectable, NotFoundException } from '@nestjs/common';
import { formatMoney, moneyOrNull } from '../common/money';
import { normalisePhone } from '../common/phone';
import { Prisma } from '../generated/prisma/client';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { QuotesService } from '../quotes/quotes.service';
import { SettingsService } from '../settings/settings.service';
import type { CreatedOrderDto, CreateOrderDto } from './create-order.dto';
import { confirmedPrice } from './confirmed-price';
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
  ) {}

  /** Saves a request. Karen confirms its real price later. */
  async create(order: CreateOrderDto): Promise<CreatedOrderDto> {
    const { rate, settings, itemsTotalEgp } = await this.quotes.priceItems(
      order.items,
    );
    const data = {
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
        // One create, so the order, its items and its history are saved
        // together or not at all.
        return await this.prisma.order.create({
          data: { ...data, orderNumber: newOrderNumber() },
          select: { orderNumber: true },
        });
      } catch (error) {
        // The number is the only unique field, so P2002 means it is taken.
        const isTaken =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002';
        if (!isTaken || attempt === ORDER_NUMBER_ATTEMPTS) throw error;
      }
    }
  }

  /**
   * What a customer may see of an order: never the name, address or rate.
   *
   * The answer is the same whether the number or the phone is wrong, so it
   * never tells a stranger that an order exists.
   */
  async track({ orderNumber, phone }: TrackOrderDto): Promise<TrackedOrderDto> {
    const number = orderNumber.trim().toUpperCase();
    const contactPhone = normalisePhone(phone);
    const order =
      contactPhone && /^GG-[A-Z0-9]+$/.test(number)
        ? await this.prisma.order.findFirst({
            where: { orderNumber: number, contactPhone },
            include: {
              items: { select: { isHeavy: true, unitPriceEgp: true } },
              payments: true,
              refunds: true,
              statusHistory: { orderBy: { id: 'asc' } },
            },
          })
        : null;
    if (!order) {
      throw new NotFoundException(
        'No order was found with this order number and phone number.',
      );
    }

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
      paymentDue: due && {
        type: due.type,
        amountEgp: formatMoney(due.amountEgp),
        instapayAddress: await this.settings.getInstapayAddress(),
      },
    };
  }
}

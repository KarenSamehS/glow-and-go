import { createHash } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service';
import { type Decimal, formatMoney, moneyOrNull } from '../common/money';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import { type Order, Prisma } from '../generated/prisma/client';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { changeDelivery, getCourierFee } from './change-delivery';
import type { ChooseDeliveryDto } from './choose-delivery.dto';
import type { CreatedOrderDto, CreateOrderDto } from './create-order.dto';
import { confirmedPrice } from './confirmed-price';
import { findCustomerOrder } from './find-customer-order';
import { getOrderAmounts } from './order-amounts';
import { lockOrder } from './lock-order';
import { newOrderNumber } from './order-number';
import { getPaymentDue } from './payment-due';
import type { TrackedOrderDto, TrackOrderDto } from './track-order.dto';

const ORDER_NUMBER_ATTEMPTS = 5;

type DeliveryFields = Pick<
  Order,
  'orderNumber' | 'deliveryMethod' | 'deliveryFeeEgp' | 'address'
>;

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly settings: SettingsService,
    private readonly alerts: AlertsService,
  ) {}

  /**
   * Saves a request. The customer gets an order number and no price, because
   * Karen confirms every price first. The suggested one is for Karen only.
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
    const [rate, { discountLimitPercent }] = await Promise.all([
      this.exchangeRates.getCurrent(),
      this.settings.getPricing(),
    ]);
    // A cart has no items yet, so there is nothing to suggest a price for.
    const suggestedItemsEgp =
      order.items &&
      this.pricing.suggestedItemsTotal(order.items, {
        discountLimitPercent,
        aedToEgp: rate.aedToEgp,
      });
    const data = {
      idempotencyKey,
      requestHash,
      contactName: order.contactName,
      contactPhone: order.contactPhone,
      city: order.city,
      cartUrl: order.cartUrl,
      exchangeRateId: rate.id,
      discountLimitPercent,
      estimatedItemsEgp: suggestedItemsEgp,
      items: {
        create: order.items?.map((item) => ({
          source: 'shein_link' as const,
          sheinUrl: item.sheinUrl,
          size: item.size,
          color: item.color,
          quantity: item.quantity,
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
              create: this.newOrderAlert(orderNumber, order, suggestedItemsEgp),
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
    suggestedItemsEgp?: Decimal,
  ) {
    const lines = [`${orderNumber} is waiting for its price.`];
    if (items && suggestedItemsEgp) {
      const pieces = items.reduce((total, item) => total + item.quantity, 0);
      lines.push(
        `${pieces} ${pieces === 1 ? 'piece' : 'pieces'}.`,
        `Suggested price: ${formatMoney(suggestedItemsEgp)} EGP, without anything extra for heavy items.`,
      );
    } else {
      lines.push(
        'The customer sent a SHEIN cart link. Enter its items first, then confirm their prices.',
      );
    }
    return this.alerts.newAlert(
      `New customer order ${orderNumber}`,
      lines.join('\n'),
    );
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

  /**
   * Saves whether the customer wants the order delivered or picks it up, which
   * settles the fee. It can change until the order goes out.
   */
  async chooseDelivery(
    orderNumber: string,
    { phone, deliveryMethod, address }: ChooseDeliveryDto,
  ): Promise<TrackedOrderDto> {
    const { id } = await findCustomerOrder(this.prisma, orderNumber, phone);
    const { alexandriaFeeEgp } = await this.settings.getPricing();
    await this.prisma.$transaction(async (tx) => {
      const order = await lockOrder(tx, id);
      if (order.status !== 'arrived') {
        throw new ConflictException(
          'Delivery or pickup can be chosen once the order has arrived, until it goes out.',
        );
      }
      const choice =
        deliveryMethod === 'pickup'
          ? { deliveryMethod }
          : { deliveryMethod, address };
      const saved = await tx.order.update({
        where: { id },
        data: changeDelivery(order, choice, alexandriaFeeEgp, this.pricing),
      });
      const alert = this.deliveryAlert(order, saved);
      if (alert) {
        await tx.emailAlert.create({ data: { ...alert, orderId: id } });
      }
    });
    void this.alerts.wake();
    return this.track({ orderNumber, phone });
  }

  /** Nothing if the customer sent the same choice again. */
  private deliveryAlert(
    before: DeliveryFields,
    { orderNumber, deliveryMethod, deliveryFeeEgp, address }: DeliveryFields,
  ) {
    if (deliveryMethod !== before.deliveryMethod) {
      return deliveryMethod === 'pickup'
        ? this.alerts.newAlert(
            `Pickup chosen for ${orderNumber}`,
            `The customer will pick up ${orderNumber}.\nMove it to ready for pickup when it is.`,
          )
        : this.alerts.newAlert(
            `Delivery chosen for ${orderNumber}`,
            `${orderNumber} will be delivered, for a fee of ${moneyOrNull(deliveryFeeEgp)} EGP.\nThe address is in the customer order.`,
          );
    }
    if (address !== before.address) {
      return this.alerts.newAlert(
        `New delivery address for ${orderNumber}`,
        `The customer changed the delivery address of ${orderNumber}.\nThe new one is in the customer order.`,
      );
    }
    return undefined;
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
      // Field by field, so SHEIN's prices and the heavy marks stay out.
      items: order.items.map((item) => ({
        description: item.description,
        sheinUrl: item.sheinUrl,
        size: item.size,
        color: item.color,
        quantity: item.quantity,
        removedQuantity: item.removedQuantity,
        removedReason: item.removedReason,
        priceEachEgp:
          item.unitPriceEgp &&
          formatMoney(item.unitPriceEgp.add(item.heavySurchargeEgp)),
        lineTotalEgp: moneyOrNull(item.lineTotalEgp),
      })),
      price: confirmedPrice(order),
      deliveryMethod: order.deliveryMethod,
      deliveryChoice:
        order.status === 'arrived'
          ? {
              courierFeeEgp: moneyOrNull(
                getCourierFee(
                  order,
                  (await this.settings.getPricing()).alexandriaFeeEgp,
                ),
              ),
            }
          : null,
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

import { ConflictException, Injectable } from '@nestjs/common';
import { AlertsService } from '../alerts/alerts.service';
import { formatMoney, moneyOrNull } from '../common/money';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { Order } from '../generated/prisma/client';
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
import { getPaymentDue } from './payment-due';
import { saveOrderOnce } from './save-order-once';
import type { TrackedOrderDto, TrackOrderDto } from './track-order.dto';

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
   * Saves a request. Nobody has a price yet: Karen looks up SHEIN's prices and
   * confirms what the customer pays. Sending it again returns the first order.
   */
  async create(
    order: CreateOrderDto,
    idempotencyKey: string,
  ): Promise<CreatedOrderDto> {
    const [rate, { discountLimitPercent }] = await Promise.all([
      this.exchangeRates.getCurrent(),
      this.settings.getPricing(),
    ]);
    const { orderNumber } = await saveOrderOnce(
      this.prisma,
      idempotencyKey,
      order,
      // One create, so the order, its items, history and alert are saved
      // together or not at all.
      (fields) =>
        this.prisma.order.create({
          data: {
            ...fields,
            contactName: order.contactName,
            contactPhone: order.contactPhone,
            city: order.city,
            cartUrl: order.cartUrl,
            exchangeRateId: rate.id,
            discountLimitPercent,
            items: {
              create: order.items?.map((item) => ({
                source: 'shein_link' as const,
                sheinUrl: item.sheinUrl,
                size: item.size,
                color: item.color,
                quantity: item.quantity,
              })),
            },
            statusHistory: { create: { toStatus: 'requested' } },
            emailAlerts: {
              create: this.newOrderAlert(fields.orderNumber, order),
            },
          },
          select: { id: true, orderNumber: true },
        }),
    );
    void this.alerts.wake();
    return { orderNumber };
  }

  private newOrderAlert(orderNumber: string, { items }: CreateOrderDto) {
    const lines = [`${orderNumber} is waiting for its price.`];
    if (items) {
      const pieces = items.reduce((total, item) => total + item.quantity, 0);
      lines.push(
        `${pieces} ${pieces === 1 ? 'piece' : 'pieces'}.`,
        "Type SHEIN's prices from the links, then confirm what the customer pays.",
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
        lastPayment?.status === 'rejected' &&
        // A rejected deposit no longer matters once Karen skipped the deposit.
        (lastPayment.type === 'balance' || order.status === 'quoted')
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

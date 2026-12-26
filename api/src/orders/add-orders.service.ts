import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Decimal, formatMoney, moneyOrNull } from '../common/money';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { Prisma } from '../generated/prisma/client';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import type {
  AddedPricePreviewDto,
  AddOrderDto,
  PreviewAddedPriceDto,
} from './add-order.dto';
import { changeStatus } from './change-status';
import { lockOrder } from './lock-order';
import { markDepositPaid } from './mark-deposit-paid';
import { priceItems } from './price-items';
import { saveOrderOnce } from './save-order-once';
import { skipDeposit } from './skip-deposit';

const HOUR = 60 * 60 * 1000;

/** Orders that Karen adds for customers who ordered by message. */
@Injectable()
export class AddOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly exchangeRates: ExchangeRatesService,
    private readonly settings: SettingsService,
  ) {}

  /**
   * Saves an order with its price already confirmed and its deposit paid or
   * skipped, so it joins the next batch at once. Returns its id. No email is
   * sent, because Karen knows about it.
   */
  async add(
    order: AddOrderDto,
    idempotencyKey: string,
    adminId: number,
  ): Promise<number> {
    checkItemNames(order);
    const [quoteHours, { rate, discountLimitPercent, items, totals }] =
      await Promise.all([this.settings.getQuoteHours(), this.price(order)]);
    if (!totals) {
      throw new BadRequestException("Type SHEIN's price of every item.");
    }
    const { itemsTotalEgp, depositEgp } = totals;
    const paidEgp = new Decimal(order.depositPaidEgp);
    if (paidEgp.gt(itemsTotalEgp)) {
      throw new ConflictException(
        `The deposit cannot be more than the total: ${formatMoney(itemsTotalEgp)} EGP.`,
      );
    }

    const now = new Date();
    const data = {
      contactName: order.contactName,
      contactPhone: order.contactPhone,
      city: order.city,
      cartUrl: order.cartUrl,
      exchangeRateId: rate.id,
      discountLimitPercent,
      estimatedItemsEgp: order.cartUrl
        ? this.pricing.itemsTotal(
            items.map(({ suggestedUnitPriceEgp }, index) =>
              this.pricing.lineTotal({
                unitPriceEgp: suggestedUnitPriceEgp ?? new Decimal(0),
                heavySurchargeEgp: new Decimal(0),
                quantity: order.items[index].quantity,
              }),
            ),
          )
        : null,
      itemsTotalEgp,
      // The delivery fee joins the total later, when the customer chooses.
      totalEgp: itemsTotalEgp,
      // What was really paid is this order's deposit, so it is paid in full.
      depositEgp: paidEgp.gt(0) ? paidEgp : depositEgp,
      quotedAt: now,
      quoteExpiresAt: new Date(now.getTime() + quoteHours * HOUR),
      items: {
        create: items.map(({ prices }, index) => {
          const { sheinUrl, description, size, color, quantity } =
            order.items[index];
          return {
            source: 'shein_link' as const,
            sheinUrl,
            description,
            size,
            color,
            quantity,
            ...prices,
          };
        }),
      },
      statusHistory: {
        create: {
          toStatus: 'requested' as const,
          changedById: adminId,
          note: 'Added in the dashboard',
        },
      },
    };
    const { id } = await saveOrderOnce(
      this.prisma,
      idempotencyKey,
      order,
      (fields) =>
        this.prisma.$transaction(async (tx) => {
          const saved = await tx.order.create({ data: { ...fields, ...data } });
          await changeStatus(tx, saved, 'quoted', { adminId });
          if (paidEgp.gt(0)) {
            await tx.payment.create({
              data: paidDeposit(saved.id, paidEgp, adminId, now),
            });
            await markDepositPaid(
              tx,
              { ...saved, status: 'quoted', paidEgp },
              adminId,
            );
          } else {
            await skipDeposit(tx, await lockOrder(tx, saved.id), adminId);
          }
          return saved;
        }),
    );
    return id;
  }

  /** What an order with these prices would come to. Nothing is saved. */
  async previewPrice(
    body: PreviewAddedPriceDto,
  ): Promise<AddedPricePreviewDto> {
    const { rate, items, totals } = await this.price(body);
    return {
      aedToEgp: rate.aedToEgp.toString(),
      items: items.map(({ suggestedUnitPriceEgp, prices }) => ({
        suggestedUnitPriceEgp: moneyOrNull(suggestedUnitPriceEgp),
        lineTotalEgp: moneyOrNull(prices.lineTotalEgp),
      })),
      itemsTotalEgp: moneyOrNull(totals?.itemsTotalEgp ?? null),
      depositEgp: moneyOrNull(totals?.depositEgp ?? null),
    };
  }

  /** Prices the items at today's rate, with the code that prices any order. */
  private async price({ items, discountLimitPercent }: PreviewAddedPriceDto) {
    const [rate, settings] = await Promise.all([
      this.exchangeRates.getCurrent(),
      this.settings.getPricing(),
    ]);
    // They have no ids yet, so their places in the list stand in for them.
    const priced = priceItems(
      {
        discountLimitPercent: settings.discountLimitPercent,
        items: items.map(({ quantity }, id) => ({
          id,
          quantity,
          removedQuantity: 0,
          originalPriceAed: null,
          discountedPriceAed: null,
        })),
      },
      {
        discountLimitPercent,
        items: items.map((item, id) => ({ ...item, id })),
      },
      rate.aedToEgp,
      settings.depositPercent,
      this.pricing,
    );
    return { rate, ...priced };
  }
}

/** Every item needs something that says what to buy. */
function checkItemNames({ cartUrl, items }: AddOrderDto): void {
  if (cartUrl && items.some(({ description }) => !description)) {
    throw new BadRequestException('Say what each item of the cart is.');
  }
  if (!cartUrl && items.some(({ sheinUrl }) => !sheinUrl)) {
    throw new BadRequestException('Send the SHEIN link of every item.');
  }
}

/** Already confirmed, because Karen saw the money before typing it. */
function paidDeposit(
  orderId: number,
  amountEgp: Decimal,
  adminId: number,
  now: Date,
): Prisma.PaymentUncheckedCreateInput {
  return {
    orderId,
    type: 'deposit',
    status: 'confirmed',
    expectedEgp: amountEgp,
    confirmedEgp: amountEgp,
    submittedAt: now,
    reviewedById: adminId,
    reviewedAt: now,
    history: {
      create: {
        toStatus: 'confirmed',
        changedById: adminId,
        note: 'Recorded in the dashboard',
      },
    },
  };
}

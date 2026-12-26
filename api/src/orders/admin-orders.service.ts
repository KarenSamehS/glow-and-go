import { Injectable, NotFoundException } from '@nestjs/common';
import { formatMoney, moneyOrNull } from '../common/money';
import { ExchangeRatesService } from '../exchange-rates/exchange-rates.service';
import type { Prisma } from '../generated/prisma/client';
import { PricingService } from '../pricing/pricing.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AdminOrderDto,
  AdminOrderListDto,
  AdminOrderSummaryDto,
  ListOrdersDto,
  OrderNeed,
  OrderNeedsDto,
} from './admin-orders.dto';
import { confirmedPrice } from './confirmed-price';
import { getOrderAmounts } from './order-amounts';
import { toOrderPayment, toOrderRefund } from './to-order-payment';

const PAGE_SIZE = 20;

/** What every order needs to be summed up in the list. */
const SUMMARY_INCLUDE = {
  batch: { select: { id: true, name: true } },
  payments: { select: { status: true, confirmedEgp: true } },
  refunds: { select: { amountEgp: true } },
} satisfies Prisma.OrderInclude;

type OrderForSummary = Prisma.OrderGetPayload<{
  include: typeof SUMMARY_INCLUDE;
}>;

/** Past "quoted", the whole deposit was confirmed, or Karen skipped it. */
const DEPOSIT_PAID: Prisma.OrderWhereInput = {
  OR: [
    { status: { notIn: ['requested', 'quoted', 'cancelled'] } },
    // An order can only be cancelled before any payment is confirmed, or after
    // the deposit is paid. So a confirmed payment shows which it was.
    { status: 'cancelled', payments: { some: { status: 'confirmed' } } },
  ],
};

/** Which orders need each thing now. */
function needs(now: Date): Record<OrderNeed, Prisma.OrderWhereInput> {
  return {
    price: {
      OR: [
        { status: 'requested' },
        // The same rule as isQuoteExpired.
        {
          status: 'quoted',
          quoteExpiresAt: { lte: now },
          payments: { every: { status: 'rejected' } },
        },
      ],
    },
    payment_check: { payments: { some: { status: 'pending' } } },
    batch: { status: 'deposit_paid', batchId: null },
    shein_order: { status: 'deposit_paid' },
    delivery: {
      status: { in: ['arrived', 'out_for_delivery', 'ready_for_pickup'] },
    },
  };
}

function matches(search: string): Prisma.OrderWhereInput {
  // Prisma leaves the database's own wildcards in, so they are made text here.
  const contains = search.replace(/[\\%_]/g, '\\$&');
  // Phones are saved as +2010..., so 010... and 2010... look for 10...
  const digits = search.replace(/[\s\-()+]/g, '').replace(/^(0020|20|0)/, '');
  return {
    OR: [
      { contactName: { contains, mode: 'insensitive' } },
      { orderNumber: { contains, mode: 'insensitive' } },
      ...(/^[0-9]{3,}$/.test(digits)
        ? [{ contactPhone: { contains: digits } }]
        : []),
    ],
  };
}

/** Orders as Karen sees them. OrdersService has what customers may see. */
@Injectable()
export class AdminOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly exchangeRates: ExchangeRatesService,
  ) {}

  async list(filters: ListOrdersDto): Promise<AdminOrderListDto> {
    const { status, batch, phone, depositPaid, need, search } = filters;
    const page = filters.page ?? 1;
    const where: Prisma.OrderWhereInput = {
      status,
      batchId: batch,
      contactPhone: phone,
      AND: [
        depositPaid ? DEPOSIT_PAID : {},
        need ? needs(new Date())[need] : {},
        search ? matches(search) : {},
      ],
      ...(depositPaid === false && { NOT: DEPOSIT_PAID }),
    };
    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        include: SUMMARY_INCLUDE,
        orderBy: { id: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
      this.prisma.order.count({ where }),
    ]);
    const now = new Date();
    return {
      orders: orders.map((order) => this.summarise(order, now)),
      page,
      pageSize: PAGE_SIZE,
      total,
    };
  }

  async countNeeds(): Promise<OrderNeedsDto> {
    const entries = await Promise.all(
      Object.entries(needs(new Date())).map(async ([need, where]) => [
        need,
        await this.prisma.order.count({ where }),
      ]),
    );
    return Object.fromEntries(entries) as OrderNeedsDto;
  }

  async get(id: number): Promise<AdminOrderDto> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        ...SUMMARY_INCLUDE,
        exchangeRate: true,
        items: { orderBy: { id: 'asc' } },
        payments: {
          orderBy: { id: 'asc' },
          include: { reviewedBy: { select: { email: true } } },
        },
        refunds: {
          orderBy: { id: 'asc' },
          include: { refundedBy: { select: { email: true } } },
        },
        statusHistory: {
          orderBy: { id: 'asc' },
          include: { changedBy: { select: { email: true } } },
        },
      },
    });
    if (!order) throw new NotFoundException('There is no order with this id.');

    const summary = this.summarise(order, new Date());
    // The rate that confirming the price now would use.
    const rate = summary.quoteExpired
      ? await this.exchangeRates.getCurrent()
      : order.exchangeRate;
    const canBePriced =
      order.status === 'requested' || order.status === 'quoted';

    return {
      ...summary,
      address: order.address,
      courierFeeEgp: moneyOrNull(order.courierFeeEgp),
      aedToEgp: order.exchangeRate.aedToEgp.toString(),
      discountLimitPercent: order.discountLimitPercent.toString(),
      deliveredAt: order.deliveredAt,
      items: order.items.map((item) => ({
        id: item.id,
        description: item.description,
        sheinUrl: item.sheinUrl,
        size: item.size,
        color: item.color,
        quantity: item.quantity,
        isHeavy: item.isHeavy,
        originalPriceAed: moneyOrNull(item.originalPriceAed),
        discountedPriceAed: moneyOrNull(item.discountedPriceAed),
        suggestedUnitPriceEgp:
          canBePriced && item.originalPriceAed && item.discountedPriceAed
            ? formatMoney(
                this.pricing.itemPrice({
                  originalPriceAed: item.originalPriceAed,
                  discountedPriceAed: item.discountedPriceAed,
                  discountLimitPercent: order.discountLimitPercent,
                  aedToEgp: rate.aedToEgp,
                }).unitPriceEgp,
              )
            : null,
        chargedPriceAed: moneyOrNull(item.chargedPriceAed),
        unitPriceEgp: moneyOrNull(item.unitPriceEgp),
        lineTotalEgp: moneyOrNull(item.lineTotalEgp),
        heavySurchargeEgp: formatMoney(item.heavySurchargeEgp),
        removedQuantity: item.removedQuantity,
        removedReason: item.removedReason,
      })),
      payments: order.payments.map(toOrderPayment),
      refunds: order.refunds.map(toOrderRefund),
      history: order.statusHistory.map((entry) => ({
        fromStatus: entry.fromStatus,
        toStatus: entry.toStatus,
        changedBy: entry.changedBy?.email ?? null,
        note: entry.note,
        at: entry.createdAt,
      })),
    };
  }

  private summarise(order: OrderForSummary, now: Date): AdminOrderSummaryDto {
    const amounts = getOrderAmounts(order, this.pricing, now);
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      quoteExpired: amounts.quoteExpired,
      paymentInReview: amounts.paymentInReview,
      contactName: order.contactName,
      contactPhone: order.contactPhone,
      city: order.city,
      deliveryMethod: order.deliveryMethod,
      batch: order.batch,
      cartUrl: order.cartUrl,
      estimatedItemsEgp: moneyOrNull(order.estimatedItemsEgp),
      price: confirmedPrice(order),
      paidEgp: formatMoney(amounts.paidEgp),
      refundedEgp: formatMoney(amounts.refundedEgp),
      balanceEgp: moneyOrNull(amounts.balanceEgp),
      createdAt: order.createdAt,
    };
  }
}

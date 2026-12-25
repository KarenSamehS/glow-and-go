import type { Prisma, PrismaClient } from '../src/generated/prisma/client';

export const DAY = 24 * 60 * 60 * 1000;
export const SETTINGS = {
  deposit_percent: '30',
  discount_limit_percent: '20',
  quote_hours: '24',
  delivery_fee_alexandria_egp: '70',
  delivery_fee_cairo_up_to_2kg_egp: '140',
  delivery_fee_cairo_up_to_5kg_egp: '190',
};

/** The dress and the heavy bag from the approved design, not priced yet. */
export const DRESS = {
  source: 'shein_link',
  sheinUrl: 'https://ar.shein.com/dress-p-1.html',
  size: 'M',
  color: 'Pink',
  quantity: 1,
  originalPriceAed: '100',
  discountedPriceAed: '50',
} as const;
export const BAG = {
  source: 'shein_link',
  sheinUrl: 'https://ar.shein.com/bag-p-2.html',
  quantity: 1,
  isHeavy: true,
  originalPriceAed: '60',
  discountedPriceAed: '60',
} as const;

/** The same items once Karen has confirmed their prices. */
export const PRICED_DRESS = {
  ...DRESS,
  chargedPriceAed: '80',
  unitPriceEgp: '1320',
  lineTotalEgp: '1320',
};
export const PRICED_BAG = {
  ...BAG,
  chargedPriceAed: '60',
  unitPriceEgp: '990',
  heavySurchargeEgp: '100',
  lineTotalEgp: '1090',
};
export const confirmedPrice = () => ({
  deliveryMethod: 'courier' as const,
  address: '1 Test Street',
  itemsTotalEgp: '2410',
  deliveryFeeEgp: '70',
  totalEgp: '2480',
  depositEgp: '723',
  quotedAt: new Date(),
  quoteExpiresAt: new Date(Date.now() + DAY),
});

let orders = 0;

/** Makes orders straight in the database, in whatever state a test needs. */
export function orderMaker(prisma: PrismaClient, rateId: () => number) {
  const make = (
    data: Partial<Prisma.OrderUncheckedCreateInput>,
    items: Prisma.OrderItemUncheckedCreateWithoutOrderInput[],
  ) =>
    prisma.order.create({
      data: {
        orderNumber: `GG-T${++orders}`,
        contactName: 'Test Customer',
        contactPhone: '+201012345678',
        city: 'alexandria',
        exchangeRateId: rateId(),
        discountLimitPercent: '20',
        estimatedItemsEgp: '1320',
        items: { create: items },
        statusHistory: { create: { toStatus: 'requested' } },
        ...data,
      },
      include: { items: { orderBy: { id: 'asc' } } },
    });
  return {
    /** A new request, before its price is confirmed. */
    requested: (data: Partial<Prisma.OrderUncheckedCreateInput> = {}) =>
      make(data, [DRESS, BAG]),
    /**
     * An order whose price is confirmed, with delivery already chosen so the
     * total is final: 2,480 EGP with a 723 EGP deposit.
     */
    priced: (data: Partial<Prisma.OrderUncheckedCreateInput> = {}) =>
      make({ status: 'quoted', ...confirmedPrice(), ...data }, [
        PRICED_DRESS,
        PRICED_BAG,
      ]),
  };
}

export const payment = (
  orderId: number,
  data: Partial<Prisma.PaymentUncheckedCreateInput> = {},
): Prisma.PaymentUncheckedCreateInput => ({
  orderId,
  type: 'deposit',
  status: 'confirmed',
  expectedEgp: '723',
  confirmedEgp: '723',
  instapayReference: `REF-${Math.random()}`,
  screenshotId: 'test.png',
  ...data,
});

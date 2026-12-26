import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '../src/generated/prisma/client';
import { createTestDatabase } from './test-database';

/** The rules the database itself enforces, whatever the API does. */
describe('Database rules (e2e)', () => {
  let prisma: PrismaClient;
  let adminId: number;
  let rateId: number;

  beforeAll(async () => {
    ({ prisma } = await createTestDatabase('rules'));
    const admin = await prisma.adminUser.create({
      data: { email: `${randomUUID()}@example.com`, passwordHash: 'unused' },
    });
    adminId = admin.id;
    const rate = await prisma.exchangeRate.create({
      data: { aedToEgp: '16.5', setById: adminId },
    });
    rateId = rate.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  function createOrder(data: Partial<Prisma.OrderUncheckedCreateInput> = {}) {
    return prisma.order.create({
      data: {
        orderNumber: randomUUID(),
        contactName: 'Test Customer',
        contactPhone: '+201000000000',
        city: 'alexandria',
        exchangeRateId: rateId,
        discountLimitPercent: '20',
        estimatedItemsEgp: '1320',
        ...data,
      },
    });
  }

  async function createItem(
    data: Partial<Prisma.OrderItemUncheckedCreateInput> = {},
  ) {
    const order = await createOrder();
    return prisma.orderItem.create({
      data: {
        orderId: order.id,
        source: 'shein_link',
        sheinUrl: 'https://ar.shein.com/dress-p-1.html',
        quantity: 2,
        originalPriceAed: '100',
        discountedPriceAed: '50',
        ...data,
      },
    });
  }

  function createPayment(
    orderId: number,
    data: Partial<Prisma.PaymentUncheckedCreateInput> = {},
  ) {
    return prisma.payment.create({
      data: {
        orderId,
        type: 'deposit',
        expectedEgp: '396',
        instapayReference: randomUUID(),
        screenshotId: 'test-screenshot',
        ...data,
      },
    });
  }

  describe('InstaPay references', () => {
    it.each(['pending', 'confirmed'] as const)(
      'refuses a reference that is on a %s payment',
      async (status) => {
        const [first, second] = [await createOrder(), await createOrder()];
        const { instapayReference } = await createPayment(first.id, { status });
        await expect(
          createPayment(second.id, { instapayReference }),
        ).rejects.toMatchObject({ code: 'P2002' });
      },
    );

    it('accepts a reference again after its payment was rejected', async () => {
      const order = await createOrder();
      const { instapayReference } = await createPayment(order.id, {
        status: 'rejected',
      });
      const again = await createPayment(order.id, { instapayReference });
      expect(again.status).toBe('pending');
    });
  });

  describe('Payments sent twice', () => {
    it('refuses a second one on the order until the first is rejected', async () => {
      const order = await createOrder();
      const idempotencyKey = randomUUID();
      const first = await createPayment(order.id, {
        idempotencyKey,
        status: 'confirmed',
      });
      const again = () => createPayment(order.id, { idempotencyKey });
      await expect(again()).rejects.toMatchObject({ code: 'P2002' });
      await prisma.payment.update({
        where: { id: first.id },
        data: { status: 'rejected' },
      });
      await expect(again()).resolves.toBeDefined();
    });
  });

  describe('Pending payments', () => {
    it('allows only one at a time on an order', async () => {
      const order = await createOrder();
      await createPayment(order.id);
      await expect(createPayment(order.id)).rejects.toMatchObject({
        code: 'P2002',
      });
    });

    it('allows a new one once the last was reviewed', async () => {
      const order = await createOrder();
      await createPayment(order.id, { status: 'confirmed' });
      await createPayment(order.id, { status: 'rejected' });
      await expect(createPayment(order.id)).resolves.toBeDefined();
    });
  });

  describe('Quantities, prices and amounts', () => {
    it.each([
      'estimatedItemsEgp',
      'itemsTotalEgp',
      'deliveryFeeEgp',
      'totalEgp',
      'depositEgp',
      'courierFeeEgp',
      'discountLimitPercent',
    ])('refuses a negative %s on an order', async (field) => {
      await expect(createOrder({ [field]: '-0.01' })).rejects.toThrow(
        /violates check constraint/,
      );
    });

    it('refuses a discount limit above 100%', async () => {
      await expect(
        createOrder({ discountLimitPercent: '100.01' }),
      ).rejects.toThrow(/orders_discount_limit_percent_check/);
    });

    it.each([
      'originalPriceAed',
      'discountedPriceAed',
      'chargedPriceAed',
      'unitPriceEgp',
      'heavySurchargeEgp',
      'lineTotalEgp',
    ])('refuses a negative %s on an item', async (field) => {
      await expect(createItem({ [field]: '-0.01' })).rejects.toThrow(
        /violates check constraint/,
      );
    });

    it('needs a link or a description to say what an item is', async () => {
      await expect(createItem({ sheinUrl: null })).rejects.toThrow(
        /order_items_link_or_description_check/,
      );
      await createItem({ sheinUrl: null, description: 'Pink dress' });
    });

    it('refuses an item with no quantity', async () => {
      await expect(createItem({ quantity: 0 })).rejects.toThrow(
        /order_items_quantity_check/,
      );
    });

    it('lets every piece be removed, but no more', async () => {
      const item = await createItem({
        quantity: 2,
        removedQuantity: 2,
        removedReason: 'out_of_stock',
      });
      expect(item.removedQuantity).toBe(2);
      for (const removedQuantity of [3, -1]) {
        await expect(
          createItem({ quantity: 2, removedQuantity }),
        ).rejects.toThrow(/order_items_removed_quantity_check/);
      }
    });

    it.each(['expectedEgp', 'confirmedEgp'])(
      'refuses a negative %s on a payment',
      async (field) => {
        const order = await createOrder();
        await expect(
          createPayment(order.id, { [field]: '-0.01' }),
        ).rejects.toThrow(/violates check constraint/);
      },
    );

    it('refuses a refund or a rate of zero', async () => {
      const order = await createOrder();
      await expect(
        prisma.refund.create({
          data: {
            orderId: order.id,
            amountEgp: '0',
            reason: 'Test',
            instapayReference: 'test',
            refundedById: adminId,
          },
        }),
      ).rejects.toThrow(/refunds_amount_egp_check/);
      await expect(
        prisma.exchangeRate.create({
          data: { aedToEgp: '0', setById: adminId },
        }),
      ).rejects.toThrow(/exchange_rates_aed_to_egp_check/);
    });

    it('keeps piasters exactly', async () => {
      const order = await createOrder({ estimatedItemsEgp: '1234567890.19' });
      const saved = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      expect(saved.estimatedItemsEgp?.toString()).toBe('1234567890.19');
    });
  });

  describe('Batch costs', () => {
    const createBatch = (aedToEgp?: string) =>
      prisma.batch.create({
        data: { name: 'Test', orderDate: new Date(), aedToEgp },
      });

    it('refuses a paid price below zero', async () => {
      await expect(createItem({ paidAed: '-0.01' })).rejects.toThrow(
        /order_items_paid_aed_check/,
      );
      const item = await createItem({ paidAed: '0' });
      expect(item.paidAed?.toString()).toBe('0');
    });

    it('refuses a rate or a weight charge of zero', async () => {
      await expect(createBatch('0')).rejects.toThrow(
        /batches_aed_to_egp_check/,
      );
      const { id: batchId } = await createBatch();
      await expect(
        prisma.weightCharge.create({ data: { batchId, amountEgp: '0' } }),
      ).rejects.toThrow(/weight_charges_amount_egp_check/);
    });
  });

  describe('Orders', () => {
    it('needs an address for courier, and none otherwise', async () => {
      const courier = {
        deliveryMethod: 'courier',
        deliveryFeeEgp: 70,
      } as const;
      const pickup = { deliveryMethod: 'pickup', deliveryFeeEgp: 0 } as const;
      const address = 'Street';
      for (const wrong of [courier, { ...pickup, address }, { address }]) {
        await expect(createOrder(wrong)).rejects.toThrow(
          /orders_address_check/,
        );
      }
      for (const right of [{ ...courier, address }, pickup, {}]) {
        await expect(createOrder(right)).resolves.toBeDefined();
      }
    });

    it('has a delivery fee exactly when delivery or pickup is chosen', async () => {
      for (const wrong of [
        { deliveryMethod: 'pickup' } as const,
        { deliveryFeeEgp: 70 },
      ]) {
        await expect(createOrder(wrong)).rejects.toThrow(
          /orders_delivery_fee_check/,
        );
      }
    });

    it('cannot be deleted while it has payments', async () => {
      const order = await createOrder();
      await createPayment(order.id);
      await expect(
        prisma.order.delete({ where: { id: order.id } }),
      ).rejects.toMatchObject({ code: 'P2003' });
    });
  });
});

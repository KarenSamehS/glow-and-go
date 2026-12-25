import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cairoDay } from '../src/common/cairo-day';
import type { PrismaClient } from '../src/generated/prisma/client';

const HOUR = 60 * 60 * 1000;
const RECEIPT = readFileSync(join(__dirname, 'receipt.png'));

// Nothing here is a real customer, price, fee or rate.
const SETTINGS = {
  depositPercent: '25',
  discountLimitPercent: '15',
  quoteHours: 24,
  alexandriaFeeEgp: '50',
  cairoUpTo2KgFeeEgp: '100',
  cairoUpTo5KgFeeEgp: '150',
  instapayAddress: 'made-up-address',
};
const CUSTOMER_RATE = '10';
const OWNER_RATE = '9.2';

export type Call = <T>(
  method: string,
  path: string,
  body?: unknown,
) => Promise<T>;

interface Item {
  size?: string;
  color?: string;
  quantity: number;
  originalPriceAed: string;
  discountedPriceAed: string;
}
interface Order {
  id: number;
  number: string;
  phone: string;
  /** What the owner finds on SHEIN. Items of a cart already have theirs. */
  sheinPrices: Pick<Item, 'originalPriceAed' | 'discountedPriceAed'>[];
}
interface OrderDetails {
  items: { id: number }[];
  payments: { id: number; status: string; expectedEgp: string }[];
}

/** Calls the running API, as the owner once there is a token. */
export function apiCaller(baseUrl: string, token?: string): Call {
  return async <T>(method: string, path: string, body?: unknown) => {
    const isForm = body instanceof FormData;
    const response = await fetch(`${baseUrl}/api/v1${path}`, {
      method,
      headers: {
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(body !== undefined &&
          !isForm && { 'Content-Type': 'application/json' }),
        ...(path === '/orders' && { 'Idempotency-Key': randomUUID() }),
      },
      body: isForm || body === undefined ? body : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`${method} ${path}: ${response.status} ${text}`);
    }
    return (text ? JSON.parse(text) : undefined) as T;
  };
}

/** Logs in, and returns the API as the owner sees it. */
export async function callAsOwner(
  baseUrl: string,
  login: { email: string; password: string },
): Promise<Call> {
  const { accessToken } = await apiCaller(baseUrl)<{ accessToken: string }>(
    'POST',
    '/admin/auth/login',
    login,
  );
  return apiCaller(baseUrl, accessToken);
}

/**
 * Fills an empty database with ten made-up orders, one at every step.
 *
 * Every order goes through the API, as a real one would, so the demo cannot
 * show something the app does not allow. Only the clock is made up.
 */
export async function fillDemo(
  prisma: PrismaClient,
  baseUrl: string,
  admin: Call,
): Promise<void> {
  if ((await prisma.order.count()) + (await prisma.batch.count()) > 0) {
    throw new Error('This database already has orders. Use an empty one.');
  }
  const customer = apiCaller(baseUrl);

  let placed = 0;
  const place = async (
    contactName: string,
    city: 'alexandria' | 'cairo',
    what: Item[] | 'cart',
  ): Promise<Order> => {
    placed += 1;
    const phone = `010${String(placed).padStart(2, '0')}000000`;
    const { orderNumber } = await customer<{ orderNumber: string }>(
      'POST',
      '/orders',
      {
        contactName,
        contactPhone: phone,
        city,
        ...(what === 'cart'
          ? { cartUrl: `https://onelink.shein.com/demo-cart-${placed}` }
          : {
              items: what.map(({ size, color, quantity }, index) => ({
                size,
                color,
                quantity,
                sheinUrl: `https://ar.shein.com/demo-item-${placed}-${index + 1}.html`,
              })),
            }),
      },
    );
    const { id } = await prisma.order.findUniqueOrThrow({
      where: { orderNumber },
    });
    const sheinPrices =
      what === 'cart'
        ? []
        : what.map(({ originalPriceAed, discountedPriceAed }) => ({
            originalPriceAed,
            discountedPriceAed,
          }));
    return { id, number: orderNumber, phone, sheinPrices };
  };
  const read = (order: Order) =>
    admin<OrderDetails>('GET', `/admin/orders/${order.id}`);
  /** `heavy` is the typed price of an item, by its place in the order. */
  const price = async (order: Order, heavy: Record<number, string> = {}) => {
    const { items } = await read(order);
    await admin('POST', `/admin/orders/${order.id}/confirm-price`, {
      items: items.map(({ id }, index) => ({
        id,
        isHeavy: index in heavy,
        ...(index in heavy && { unitPriceEgp: heavy[index] }),
        ...order.sheinPrices[index],
      })),
    });
  };
  const pay = (order: Order, type: 'deposit' | 'balance') => {
    const form = new FormData();
    form.set('phone', order.phone);
    form.set('type', type);
    form.set('instapayReference', `DEMO-${order.id}-${type}`);
    form.set('screenshot', new Blob([RECEIPT]), 'receipt.png');
    return customer('POST', `/orders/${order.number}/payments`, form);
  };
  const review = async (order: Order, rejectNote?: string) => {
    const { payments } = await read(order);
    const { id, expectedEgp } = payments.at(-1)!;
    if (rejectNote) {
      await admin('POST', `/admin/payments/${id}/reject`, { note: rejectNote });
    } else {
      await admin('POST', `/admin/payments/${id}/confirm`, {
        confirmedEgp: expectedEgp,
      });
    }
  };
  const move = async (status: string, ...orders: Order[]) => {
    for (const { id } of orders) {
      await admin('POST', `/admin/orders/${id}/status`, { status });
    }
  };
  const deliver = (order: Order, address: string) =>
    customer('POST', `/orders/${order.number}/delivery`, {
      phone: order.phone,
      deliveryMethod: 'courier',
      address,
    });
  const batches: { id: number; orderedAt: Date }[] = [];
  const newBatch = async (name: string, daysAhead: number) => {
    const orderedAt = new Date(Date.now() + daysAhead * 24 * HOUR);
    const { id } = await admin<{ id: number }>('POST', '/admin/batches', {
      name,
      orderDate: cairoDay(orderedAt),
    });
    batches.push({ id, orderedAt });
    return id;
  };
  const closeCosts = async (batchId: number, paidAed: string[]) => {
    const { items } = await admin<{ items: { id: number }[] }>(
      'GET',
      `/admin/batches/${batchId}/profit`,
    );
    await admin('PATCH', `/admin/batches/${batchId}/costs`, {
      aedToEgp: OWNER_RATE,
      items: paidAed.map((paid, index) => ({
        id: items[index].id,
        paidAed: paid,
      })),
    });
  };
  /** Lets time pass by moving everything saved so far into the past. */
  const hoursPass = async (hours: number) => {
    await moveTimes(prisma, hours);
    for (const batch of batches) {
      batch.orderedAt = new Date(batch.orderedAt.getTime() - hours * HOUR);
      await prisma.batch.update({
        where: { id: batch.id },
        data: { orderDate: new Date(cairoDay(batch.orderedAt)) },
      });
    }
  };

  await admin('PUT', '/admin/settings', SETTINGS);
  // No order uses the starting rate yet, and it is a real one.
  await prisma.exchangeRate.deleteMany();
  await admin('POST', '/admin/exchange-rates', { aedToEgp: CUSTOMER_RATE });

  // The first batch: everything in it is delivered.
  const first = await newBatch('Demo order 1', 3);
  const salma = await place('Salma', 'alexandria', [
    item(1, '120', '90', 'M', 'Black'),
    item(2, '35', '35', 'One size', 'Gold'),
  ]);
  await hoursPass(2);
  const nour = await place('Nour', 'cairo', [
    item(1, '160', '140', '39', 'Brown'),
    item(1, '80', '64', 'S', 'Cream'),
    item(1, '45', '45', 'One size', 'Red'),
  ]);
  await hoursPass(3);
  await price(salma);
  await price(nour, { 0: '1750' });
  await hoursPass(5);
  await pay(salma, 'deposit');
  await pay(nour, 'deposit');
  await hoursPass(1);
  await review(salma);
  await review(nour);
  await hoursPass(60);
  // SHEIN ran out of one of Nour's items.
  const nourItems = (await read(nour)).items;
  await admin(
    'POST',
    `/admin/orders/${nour.id}/items/${nourItems[2].id}/remove`,
    { removedQuantity: 1, reason: 'out_of_stock' },
  );
  await closeCosts(first, ['84.50', '61', '128', '60.25']);
  await admin('PATCH', `/admin/batches/${first}`, { status: 'ordered' });
  await move('ordered', salma, nour);
  await hoursPass(24 * 9);

  // The second batch: in Egypt, on its way to the customers.
  const second = await newBatch('Demo order 2', 4);
  const habiba = await place('Habiba', 'alexandria', 'cart');
  await hoursPass(4);
  await admin('PUT', `/admin/orders/${habiba.id}/cart-items`, {
    items: [
      { description: 'Floral midi dress', ...item(1, '95', '76', 'L', 'Blue') },
      { description: 'Hair clips, set of 6', ...item(3, '12', '12') },
    ],
  });
  await price(habiba);
  const farida = await place('Farida', 'alexandria', [
    item(1, '110', '99', 'M', 'Green'),
  ]);
  const mariam = await place('Mariam', 'cairo', [
    item(2, '55', '44', 'S', 'White'),
    item(1, '130', '130', undefined, 'Tan'),
  ]);
  await hoursPass(3);
  await price(farida);
  await price(mariam, { 1: '1500' });
  await hoursPass(6);
  for (const order of [habiba, farida, mariam]) await pay(order, 'deposit');
  await hoursPass(2);
  for (const order of [habiba, farida, mariam]) await review(order);

  await admin('PATCH', `/admin/batches/${first}`, { status: 'arrived' });
  await admin('POST', `/admin/batches/${first}/weight-charges`, {
    amountEgp: '320',
    note: 'First shipment',
  });
  await admin('PATCH', `/admin/orders/${nour.id}`, {
    courierFeeEgp: SETTINGS.cairoUpTo2KgFeeEgp,
  });
  await move('arrived', salma, nour);
  await hoursPass(5);
  await deliver(salma, '1 Demo Street, Alexandria');
  await deliver(nour, '2 Demo Street, Cairo');
  await hoursPass(20);
  await move('out_for_delivery', salma, nour);
  await hoursPass(4);
  await pay(salma, 'balance');
  await pay(nour, 'balance');
  await hoursPass(1);
  await review(salma);
  await review(nour);
  await move('delivered', salma, nour);
  await admin('PATCH', `/admin/batches/${first}`, { status: 'closed' });
  await hoursPass(60);

  await closeCosts(second, ['71.40', '33', '92.10', '82', '121']);
  await admin('PATCH', `/admin/batches/${second}`, {
    status: 'ordered',
    notes: 'The bag came in its own parcel.',
  });
  await move('ordered', habiba, farida, mariam);
  await hoursPass(24 * 8);

  // The third batch: still open.
  await newBatch('Demo order 3', 6);
  await admin('PATCH', `/admin/batches/${second}`, { status: 'arrived' });
  await admin('POST', `/admin/batches/${second}/weight-charges`, {
    amountEgp: '410',
    note: null,
  });
  await move('arrived', habiba, farida, mariam);
  await hoursPass(3);
  await deliver(farida, '3 Demo Street, Alexandria');
  const jana = await place('Jana', 'alexandria', [
    item(1, '88', '70', 'M', 'Pink'),
    item(2, '24', '24', undefined, 'Silver'),
  ]);
  await hoursPass(4);
  await price(jana);
  const youssef = await place('Youssef', 'cairo', [
    item(1, '75', '60', 'XL', 'Navy'),
  ]);
  await price(youssef);
  await hoursPass(18);
  await pay(jana, 'deposit');
  await hoursPass(1);
  await review(jana);
  await move('out_for_delivery', farida);

  // Today. Youssef never paid, so that price has run out.
  await hoursPass(16);
  const malak = await place('Malak', 'alexandria', [
    item(1, '140', '105', 'S', 'Lilac'),
  ]);
  await price(malak);
  await hoursPass(2);
  await pay(malak, 'deposit');
  await pay(farida, 'balance');
  await place('Laila', 'cairo', [
    item(1, '150', '120', '38', 'Black'),
    item(2, '40', '32', 'M', 'White'),
  ]);
  await hoursPass(1);
  await place('Omar', 'alexandria', 'cart');
  await hoursPass(0.5);
}

function item(
  quantity: number,
  originalPriceAed: string,
  discountedPriceAed: string,
  size?: string,
  color?: string,
): Item {
  return { size, color, quantity, originalPriceAed, discountedPriceAed };
}

/** Moves every saved time back. The login is left alone, so it stays valid. */
async function moveTimes(prisma: PrismaClient, hours: number): Promise<void> {
  const tables = await prisma.$queryRaw<{ name: string; columns: string[] }[]>`
    SELECT table_name::text AS name, array_agg(column_name::text) AS columns
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND data_type = 'timestamp with time zone'
      AND table_name NOT IN ('admin_users', 'admin_sessions', '_prisma_migrations')
    GROUP BY table_name`;
  for (const { name, columns } of tables) {
    const moves = columns.map(
      (column) => `"${column}" = "${column}" - interval '${hours} hours'`,
    );
    // The names come from the database itself, and the number from this file.
    await prisma.$executeRawUnsafe(`UPDATE "${name}" SET ${moves.join(', ')}`);
  }
}

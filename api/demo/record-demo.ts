import type { Call } from './fill-demo';

const STATUSES = [
  'requested',
  'quoted',
  'deposit_paid',
  'ordered',
  'arrived',
  'out_for_delivery',
  'ready_for_pickup',
  'delivered',
  'cancelled',
];
const NEEDS = ['price', 'payment_check', 'batch', 'shein_order', 'delivery'];

interface List {
  orders: { id: number; status: string; quoteExpired: boolean }[];
}
interface Details {
  discountLimitPercent: string;
  items: { id: number }[];
}

/**
 * Asks the API everything the dashboard reads, and keeps the answers. The
 * public demo shows them without a server. See web/src/demo/demo-api.ts.
 */
export async function recordDemo(admin: Call) {
  /** What the API answers, by request. */
  const answers: Record<string, unknown> = {};
  const record = async <T>(path: string): Promise<T> => {
    const answer = await admin<T>('GET', path);
    answers[path] = answer;
    return answer;
  };
  /** The ids of the orders that each filter leaves, such as "need=price". */
  const filters: Record<string, number[]> = {};
  const filter = async (name: string, value: string | number | boolean) => {
    const query = `${name}=${value}`;
    const { orders } = await admin<List>('GET', `/admin/orders?${query}`);
    filters[query] = orders.map(({ id }) => id);
  };

  const { orders } = await record<List>('/admin/orders');
  await record('/admin/orders/needs');
  await record('/admin/payments');
  await record('/admin/settings');
  await record('/admin/exchange-rates');
  const batches = await record<{ id: number }[]>('/admin/batches');
  for (const { id } of batches) await record(`/admin/batches/${id}/profit`);

  /** The totals of the suggested prices, for the orders waiting for one. */
  const previews: Record<number, { sent: unknown; answer: unknown }> = {};
  for (const { id, status, quoteExpired } of orders) {
    const order = await record<Details>(`/admin/orders/${id}`);
    const needsPrice = status === 'requested' || quoteExpired;
    if (!needsPrice || order.items.length === 0) continue;
    const sent = {
      items: order.items.map((item) => ({ id: item.id, isHeavy: false })),
      discountLimitPercent: order.discountLimitPercent,
    };
    previews[id] = {
      sent,
      answer: await admin('POST', `/admin/orders/${id}/preview-price`, sent),
    };
  }

  for (const status of STATUSES) await filter('status', status);
  for (const need of NEEDS) await filter('need', need);
  for (const { id } of batches) await filter('batch', id);
  for (const paid of [true, false]) await filter('depositPaid', paid);

  // Every payment has the same picture.
  const { payments } = answers['/admin/payments'] as {
    payments: { id: number }[];
  };
  const screenshot = await admin(
    'GET',
    `/admin/payments/${payments[0].id}/screenshot`,
  );

  const recording = { answers, filters, previews, screenshot };
  // Someone could own a made-up number, so the demo's are too short to call.
  return JSON.parse(
    JSON.stringify(recording).replace(/\+20(10\d{2})\d{6}/g, '+20$10000'),
  ) as typeof recording;
}

export type Recording = Awaited<ReturnType<typeof recordDemo>>;

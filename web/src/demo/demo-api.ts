import { ApiError } from '../api/client.ts';
import recorded from './recording.json';

/** What the real API answered about made-up orders. See api/demo/. */
const recording: {
  answers: Record<string, unknown>;
  filters: Record<string, number[]>;
  previews: Record<string, { sent: unknown; answer: unknown }>;
  screenshot: unknown;
} = recorded;

interface Order {
  id: number;
  contactName: string;
  contactPhone: string;
  orderNumber: string;
}

/**
 * Stands in for the API in the public demo. It only repeats recorded answers:
 * the rules are in the API, and copying them here would let the two drift apart.
 */
export function demoApi(path: string, init: RequestInit): unknown {
  if (path === '/admin/auth/refresh') return { accessToken: 'none' };

  const [resource, query] = path.split('?');
  const preview = /^\/admin\/orders\/(\d+)\/preview-price$/.exec(resource);
  if (preview) return previewPrice(preview[1], init.body);
  if (resource === '/admin/orders/preview-price') throw noNewPrices();
  if (resource === '/admin/help/ask') {
    throw new ApiError(
      409,
      'The demo cannot ask the AI. In the real dashboard, the help assistant answers from the guide.',
    );
  }
  if ((init.method ?? 'GET') !== 'GET') {
    throw new ApiError(409, 'This is a demo, so nothing is saved.');
  }
  if (/^\/admin\/payments\/\d+\/screenshot$/.test(resource)) {
    return recording.screenshot;
  }
  if (!Object.hasOwn(recording.answers, resource)) {
    throw new ApiError(404, 'This is not in the demo.');
  }
  return resource === '/admin/orders'
    ? orderList(new URLSearchParams(query))
    : recording.answers[resource];
}

function orderList(filters: URLSearchParams) {
  const all = recording.answers['/admin/orders'] as { orders: Order[] };
  let { orders } = all;
  for (const [name, value] of filters) {
    if (name === 'page') continue;
    if (name === 'search') {
      const text = value.toLowerCase();
      orders = orders.filter((order) =>
        [order.contactName, order.orderNumber, order.contactPhone].some(
          (field) => field.toLowerCase().includes(text),
        ),
      );
    } else {
      const ids = recording.filters[`${name}=${value}`] ?? [];
      orders = orders.filter(({ id }) => ids.includes(id));
    }
  }
  return { ...all, orders, total: orders.length };
}

function previewPrice(orderId: string, sent: RequestInit['body']): unknown {
  const preview = recording.previews[orderId];
  if (!preview || JSON.stringify(preview.sent) !== sent) {
    throw noNewPrices();
  }
  return preview.answer;
}

const noNewPrices = () =>
  new ApiError(
    409,
    'The demo cannot work out new prices. In the real dashboard, the API does.',
  );

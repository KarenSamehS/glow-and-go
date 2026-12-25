import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import { createQueryClient } from '../api/query-client.ts';
import { App } from '../App.tsx';
import type { AdminOrder } from './orders/orders-api.ts';
import { forgetLogin } from './session.ts';

export interface Call {
  request: string;
  body: unknown;
  token: string | null;
}
/** Answers a request with a body, or with an error's status and message. */
type Answer = unknown | ((call: Call) => unknown);

export class Refusal {
  readonly status: number;
  readonly message: unknown;
  constructor(status: number, message: unknown = 'Refused') {
    this.status = status;
    this.message = message;
  }
}

export const NO_NEEDS = {
  price: 0,
  payment_check: 0,
  batch: 0,
  shein_order: 0,
  delivery: 0,
};
export const SETTINGS = {
  depositPercent: '30',
  discountLimitPercent: '20',
  quoteHours: 24,
  alexandriaFeeEgp: '70',
  cairoUpTo2KgFeeEgp: '140',
  cairoUpTo5KgFeeEgp: '190',
  instapayAddress: null,
};

/**
 * Opens the dashboard with a stand-in for the API. `answers` are looked up by
 * request, such as "GET /admin/orders/1", and may change during a test. A
 * request without an answer fails the test. Returns every request that was
 * made, apart from the ones that only read.
 */
export function openDashboard(
  path: string,
  answers: Record<string, Answer> = {},
) {
  const all: Record<string, Answer> = answers;
  all['POST /admin/auth/refresh'] ??= { accessToken: 'token-1' };
  all['GET /admin/orders/needs'] ??= NO_NEEDS;
  all['GET /admin/batches'] ??= [];
  all['GET /admin/settings'] ??= SETTINGS;
  const reads: Call[] = [];
  const changes: Call[] = [];

  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const request = `${init.method ?? 'GET'} ${url.replace('/api/v1', '')}`;
    const call: Call = {
      request,
      body: init.body ? JSON.parse(init.body as string) : undefined,
      token: new Headers(init.headers).get('Authorization'),
    };
    if (request.startsWith('GET ')) reads.push(call);
    else if (!request.startsWith('POST /admin/auth')) {
      if (!request.endsWith('/preview-price')) changes.push(call);
    }
    if (!(request in all)) throw new Error(`Unexpected request: ${request}`);
    const found = all[request];
    const answer: unknown = await (typeof found === 'function'
      ? (found as (call: Call) => unknown)(call)
      : found);
    if (answer instanceof Refusal) {
      return new Response(JSON.stringify({ message: answer.message }), {
        status: answer.status,
      });
    }
    return answer === undefined
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(answer));
  });

  forgetLogin();
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { reads, changes };
}

/** A new request for a dress of 100 AED (now 50) and a bag of 60 AED. */
export function newOrder(change: Partial<AdminOrder> = {}): AdminOrder {
  const item = {
    description: null,
    size: null,
    color: null,
    quantity: 1,
    isHeavy: false,
    chargedPriceAed: null,
    unitPriceEgp: null,
    lineTotalEgp: null,
    heavySurchargeEgp: '0.00',
    removedQuantity: 0,
    removedReason: null,
  };
  return {
    id: 1,
    orderNumber: 'GG-7K4M2Q',
    status: 'requested',
    quoteExpired: false,
    paymentInReview: false,
    contactName: 'Mariam',
    contactPhone: '+201012345678',
    city: 'alexandria',
    deliveryMethod: null,
    batch: null,
    cartUrl: null,
    estimatedItemsEgp: '2310.00',
    price: null,
    paidEgp: '0.00',
    refundedEgp: '0.00',
    balanceEgp: null,
    createdAt: '2027-01-05T10:00:00.000Z',
    address: null,
    courierFeeEgp: null,
    aedToEgp: '16.5',
    discountLimitPercent: '20',
    deliveredAt: null,
    items: [
      {
        ...item,
        id: 11,
        sheinUrl: 'https://ar.shein.com/dress-p-1.html',
        size: 'M',
        color: 'Pink',
        originalPriceAed: '100.00',
        discountedPriceAed: '50.00',
        suggestedUnitPriceEgp: '1320.00',
      },
      {
        ...item,
        id: 12,
        sheinUrl: 'https://ar.shein.com/bag-p-2.html',
        originalPriceAed: '60.00',
        discountedPriceAed: '60.00',
        suggestedUnitPriceEgp: '990.00',
      },
    ],
    payments: [],
    refunds: [],
    history: [
      {
        fromStatus: null,
        toStatus: 'requested',
        changedBy: null,
        note: null,
        at: '2027-01-05T10:00:00.000Z',
      },
    ],
    ...change,
  };
}

/** The same order, priced at 2,310 EGP with a deposit of 693 EGP. */
export function pricedOrder(change: Partial<AdminOrder> = {}): AdminOrder {
  const order = newOrder();
  const [dress, bag] = order.items;
  return {
    ...order,
    status: 'quoted',
    price: {
      itemsTotalEgp: '2310.00',
      deliveryFeeEgp: null,
      totalEgp: '2310.00',
      depositEgp: '693.00',
      expiresAt: '2027-01-06T10:00:00.000Z',
    },
    balanceEgp: '2310.00',
    items: [
      { ...dress, unitPriceEgp: '1320.00', lineTotalEgp: '1320.00' },
      { ...bag, unitPriceEgp: '990.00', lineTotalEgp: '990.00' },
    ],
    ...change,
  };
}

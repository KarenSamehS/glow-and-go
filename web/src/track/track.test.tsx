import { QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TrackedOrder } from '../api/orders.ts';
import { createQueryClient } from '../api/query-client.ts';
import { App } from '../App.tsx';

const LOGIN = { orderNumber: 'GG-7K4M2Q', phone: '01012345678' };
const AT = '2027-01-10T10:00:00.000Z';

const REQUESTED: TrackedOrder = {
  orderNumber: LOGIN.orderNumber,
  status: 'requested',
  quoteExpired: false,
  timeline: [{ status: 'requested', at: AT }],
  items: [
    {
      description: null,
      sheinUrl: 'https://ar.shein.com/dress-p-1.html',
      size: 'M',
      color: 'Pink',
      quantity: 2,
      removedQuantity: 0,
      removedReason: null,
      priceEachEgp: null,
      lineTotalEgp: null,
    },
  ],
  price: null,
  deliveryMethod: null,
  deliveryChoice: null,
  paidEgp: '0.00',
  refundedEgp: '0.00',
  balanceEgp: null,
  paymentInReview: false,
  rejectedPayment: null,
  paymentDue: null,
};
const QUOTED: TrackedOrder = {
  ...REQUESTED,
  status: 'quoted',
  timeline: [...REQUESTED.timeline, { status: 'quoted', at: AT }],
  items: [
    {
      ...REQUESTED.items[0],
      priceEachEgp: '1205.00',
      lineTotalEgp: '2410.00',
    },
  ],
  price: {
    itemsTotalEgp: '2410.00',
    deliveryFeeEgp: null,
    totalEgp: '2410.00',
    depositEgp: '723.00',
    expiresAt: '2027-01-11T10:00:00.000Z',
  },
  balanceEgp: '2410.00',
  paymentDue: {
    type: 'deposit',
    amountEgp: '723.00',
    instapayAddress: 'placeholder@example',
  },
};
const ARRIVED: TrackedOrder = {
  ...QUOTED,
  status: 'arrived',
  paidEgp: '723.00',
  balanceEgp: '1687.00',
  paymentDue: null,
  deliveryChoice: { courierFeeEgp: '70.00' },
};
const ON_ITS_WAY: TrackedOrder = {
  ...ARRIVED,
  status: 'out_for_delivery',
  deliveryMethod: 'courier',
  deliveryChoice: null,
  price: { ...QUOTED.price!, deliveryFeeEgp: '70.00', totalEgp: '2480.00' },
  balanceEgp: '1757.00',
  paymentDue: {
    type: 'balance',
    amountEgp: '1757.00',
    instapayAddress: 'placeholder@example',
  },
};

type Answer = { status: number; body?: unknown } | 'no connection';
interface Call {
  path: string;
  key?: string;
  body: unknown;
}

/**
 * Stands in for the API. Tracking answers with `api.order`. Payments and
 * delivery choices get `answers`, one by one.
 */
function fakeApi(order: TrackedOrder, ...answers: Answer[]) {
  const api = { order, sent: [] as Call[], tracked: [] as unknown[] };
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    const reply = (body: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (path.endsWith('/settings/public')) {
      return reply({ depositPercent: '30', quoteHours: 24 });
    }
    const body =
      init.body instanceof FormData
        ? Object.fromEntries(init.body)
        : (JSON.parse(init.body as string) as Record<string, unknown>);
    if (path === '/api/v1/orders/track') {
      api.tracked.push(body);
      return body.orderNumber === LOGIN.orderNumber
        ? reply(api.order)
        : reply({}, 404);
    }
    const key = new Headers(init.headers).get('Idempotency-Key') ?? undefined;
    api.sent.push({ path, key, body });
    const answer = answers.shift();
    if (!answer) throw new Error(`The test did not expect ${path}.`);
    return answer === 'no connection'
      ? Promise.reject(new TypeError('Failed to fetch'))
      : reply(answer.body ?? {}, answer.status);
  });
  return api;
}

function open(state: unknown = LOGIN, pathname = '/track/order') {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={[{ pathname, state }]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const heading = (name: string | RegExp) =>
  screen.findByRole('heading', { name });
const click = (name: string | RegExp) =>
  userEvent.click(screen.getByRole('button', { name }));
const SCREENSHOT = new File(['x'], 'paid.png', { type: 'image/png' });

beforeEach(() => vi.unstubAllGlobals());

describe('The tracking form', () => {
  it('opens the order, and keeps the phone out of the address', async () => {
    const api = fakeApi(REQUESTED);
    open(null, '/track');
    await userEvent.type(screen.getByLabelText('Order number'), ' gg-7k4m2q ');
    await userEvent.type(screen.getByLabelText('Mobile number'), LOGIN.phone);
    await click('Track order');
    expect(await heading('Order GG-7K4M2Q')).toBeVisible();
    // The page shows what the form got, without asking twice.
    expect(api.tracked).toEqual([LOGIN]);
  });

  it('says when no order matches', async () => {
    fakeApi(REQUESTED);
    open(null, '/track');
    await userEvent.type(screen.getByLabelText('Order number'), 'GG-AAAAAA');
    await userEvent.type(screen.getByLabelText('Mobile number'), LOGIN.phone);
    await click('Track order');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No order was found',
    );
  });

  it('asks for what is missing before calling the API', async () => {
    const api = fakeApi(REQUESTED);
    open(null, '/track');
    await click('Track order');
    await waitFor(() =>
      expect(screen.getByLabelText('Order number')).toBeInvalid(),
    );
    expect(screen.getByLabelText('Mobile number')).toBeInvalid();
    expect(api.tracked).toHaveLength(0);
  });

  it('is shown when the order page is opened without an order', async () => {
    fakeApi(REQUESTED);
    open(null);
    expect(await heading('Track your order')).toBeVisible();
  });
});

describe('The order page', () => {
  it('shows a new request without any price', async () => {
    fakeApi(REQUESTED);
    open();
    expect(await heading("We're confirming your price")).toBeVisible();
    expect(screen.getByRole('link', { name: /Item 1/ })).toHaveAttribute(
      'href',
      'https://ar.shein.com/dress-p-1.html',
    );
    expect(screen.getByText('M, Pink, 2 pieces')).toBeVisible();
    expect(document.body).not.toHaveTextContent(/[0-9] EGP/);
    expect(screen.getByText('Order received').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
  });

  it('says that the items of a cart are still to come', async () => {
    fakeApi({ ...REQUESTED, items: [] });
    open();
    const card = (await heading('Your items')).closest('section')!;
    expect(card).toHaveTextContent('We got your SHEIN cart');
  });

  it('shows the name and price of each item of a cart', async () => {
    fakeApi({
      ...QUOTED,
      items: [
        { ...QUOTED.items[0], description: 'Pink dress', sheinUrl: null },
        { ...QUOTED.items[0], description: 'Black bag' },
      ],
    });
    open();
    const [dress, bag] = within(
      (await heading('Your items')).closest('section')!,
    ).getAllByRole('listitem');
    expect(dress).toHaveTextContent('Pink dress');
    expect(dress).toHaveTextContent('2 pieces, 1,205 EGP each');
    expect(dress).toHaveTextContent('2,410 EGP');
    expect(within(dress).queryByRole('link')).toBeNull();
    expect(within(bag).getByRole('link')).toHaveTextContent(
      'Black bag on SHEIN',
    );
  });

  it('shows what was taken off', async () => {
    fakeApi({
      ...QUOTED,
      items: [
        {
          ...QUOTED.items[0],
          removedQuantity: 1,
          removedReason: 'out_of_stock',
        },
        {
          ...QUOTED.items[0],
          removedQuantity: 2,
          removedReason: 'out_of_stock',
          lineTotalEgp: '0.00',
        },
      ],
    });
    open();
    expect(await screen.findByText('1 of 2 out of stock')).toBeVisible();
    expect(screen.getByText('Out of stock')).toBeVisible();
  });

  it('asks for a new price when the old one expired', async () => {
    fakeApi({ ...QUOTED, quoteExpired: true, paymentDue: null });
    open();
    expect(await heading('This price has expired')).toBeVisible();
    expect(screen.queryByLabelText('Payment screenshot')).toBeNull();
    // An old price must not look like one that still counts.
    expect(document.body).not.toHaveTextContent('2,410 EGP');
  });

  it('says what is left to pay while the order is on its way', async () => {
    fakeApi({ ...ARRIVED, status: 'ordered', deliveryChoice: null });
    open();
    const card = (await heading('Nothing to pay now')).closest('section')!;
    expect(card).toHaveTextContent('1,687 EGP');
  });

  it('asks nothing now of a customer who pays no deposit', async () => {
    fakeApi({
      ...QUOTED,
      status: 'deposit_paid',
      timeline: [...QUOTED.timeline, { status: 'deposit_paid', at: AT }],
      price: { ...QUOTED.price!, depositEgp: '0.00' },
      paymentDue: null,
    });
    open();
    await heading('Nothing to pay now');
    expect(
      screen.getByText(/You pay 2,410 EGP when your order reaches you/),
    ).toBeVisible();
    expect(screen.getByText('No deposit needed')).toBeVisible();
    expect(screen.queryByText('Deposit paid')).not.toBeInTheDocument();
  });

  it('shows money owed to the customer', async () => {
    fakeApi({
      ...ARRIVED,
      status: 'cancelled',
      deliveryChoice: null,
      balanceEgp: '-723.00',
    });
    open();
    const card = (await heading('This order was cancelled')).closest(
      'section',
    )!;
    expect(card).toHaveTextContent('723 EGP');
    expect(screen.getByText('To be sent back')).toBeVisible();
    // Nothing is charged for a cancelled order.
    expect(screen.queryByText('Total')).toBeNull();
  });

  it('offers to try again when the API gives no answer', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response('{}', { status: 429 })),
    );
    open();
    expect(await screen.findByRole('alert')).toBeVisible();
    fakeApi(REQUESTED);
    await click('Try again');
    expect(await heading("We're confirming your price")).toBeVisible();
  });
});

describe('Paying', () => {
  async function fillIn() {
    await userEvent.upload(
      await screen.findByLabelText('Payment screenshot'),
      SCREENSHOT,
    );
  }

  it('sends the deposit, then says it is being checked', async () => {
    const api = fakeApi(QUOTED, { status: 201 });
    open();
    expect(await heading('Pay your deposit')).toBeVisible();
    expect(screen.getByText('placeholder@example')).toBeVisible();
    expect(screen.getByText('Mon 11 Jan, 12:00 pm')).toBeVisible();
    await fillIn();
    api.order = { ...QUOTED, paymentInReview: true, paymentDue: null };
    await click("I've paid 723 EGP");

    expect(await heading("We're checking your payment")).toBeVisible();
    expect(api.sent).toHaveLength(1);
    expect(api.sent[0].path).toBe('/api/v1/orders/GG-7K4M2Q/payments');
    expect(api.sent[0].key).toMatch(/^[0-9a-f-]{36}$/);
    const { screenshot, ...rest } = api.sent[0].body as { screenshot: File };
    expect(rest).toEqual({ phone: LOGIN.phone, type: 'deposit' });
    expect(screenshot.name).toBe('paid.png');
  });

  it('asks for the balance once the order is on its way', async () => {
    fakeApi(ON_ITS_WAY);
    open();
    expect(await heading('Pay the rest')).toBeVisible();
    expect(
      screen.getByRole('button', { name: "I've paid 1,757 EGP" }),
    ).toBeEnabled();
  });

  it('asks for the whole amount if there was no deposit', async () => {
    fakeApi({
      ...ON_ITS_WAY,
      paidEgp: '0.00',
      price: { ...ON_ITS_WAY.price!, depositEgp: '0.00' },
      balanceEgp: '2480.00',
      paymentDue: { ...ON_ITS_WAY.paymentDue!, amountEgp: '2480.00' },
    });
    open();
    await heading('Pay for your order');
    await screen.findByRole('button', { name: "I've paid 2,480 EGP" });
  });

  it('asks only for a small enough image', async () => {
    const api = fakeApi(QUOTED);
    open();
    await heading('Pay your deposit');
    await click(/I've paid/);
    const upload = screen.getByLabelText('Payment screenshot');
    await waitFor(() => expect(upload).toBeInvalid());
    expect(screen.queryByRole('textbox')).toBeNull();

    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.png', {
      type: 'image/png',
    });
    await userEvent.upload(upload, big);
    expect(await screen.findByText(/5 MB or less/)).toBeVisible();
    // fireEvent, because userEvent respects the types the field accepts.
    fireEvent.change(upload, {
      target: {
        files: [new File(['x'], 'a.pdf', { type: 'application/pdf' })],
      },
    });
    expect(await screen.findByText(/JPEG, PNG or WebP/)).toBeVisible();
    expect(api.sent).toHaveLength(0);
  });

  it('says so when the order changed in the meantime', async () => {
    fakeApi(QUOTED, { status: 409 });
    open();
    await fillIn();
    await click(/I've paid/);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'order has changed',
    );
  });

  it('sends the same payment again after a lost connection', async () => {
    const api = fakeApi(QUOTED, 'no connection', { status: 201 });
    open();
    await fillIn();
    await click(/I've paid/);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Check your internet',
    );
    api.order = { ...QUOTED, paymentInReview: true, paymentDue: null };
    await click(/I've paid/);
    expect(await heading("We're checking your payment")).toBeVisible();
    expect(api.sent[1]).toEqual(api.sent[0]);
  });

  it('sends another screenshot as another payment', async () => {
    const api = fakeApi(QUOTED, 'no connection', 'no connection');
    open();
    await fillIn();
    await click(/I've paid/);
    await screen.findByRole('alert');
    await userEvent.upload(
      screen.getByLabelText('Payment screenshot'),
      new File(['x'], 'other.png', { type: 'image/png' }),
    );
    await click(/I've paid/);
    await waitFor(() => expect(api.sent).toHaveLength(2));
    expect(api.sent[1].key).not.toBe(api.sent[0].key);
  });

  it('shows why the last payment was rejected', async () => {
    fakeApi({
      ...QUOTED,
      rejectedPayment: { type: 'deposit', note: 'It did not arrive.' },
    });
    open();
    const card = (await heading('Pay your deposit')).closest('section')!;
    expect(card).toHaveTextContent('It did not arrive.');
  });

  it('says what to do while there is no InstaPay address', async () => {
    fakeApi({
      ...QUOTED,
      paymentDue: { ...QUOTED.paymentDue!, instapayAddress: null },
    });
    open();
    const card = (await heading('Pay your deposit')).closest('section')!;
    expect(card).toHaveTextContent('Message us');
    expect(screen.queryByRole('button', { name: /Copy/ })).toBeNull();
  });
});

describe('Choosing delivery or pickup', () => {
  const total = () =>
    screen.getByText("You'll pay").closest('div')!.textContent;

  it('shows the fee, then sends the address', async () => {
    const chosen: TrackedOrder = {
      ...ON_ITS_WAY,
      status: 'arrived',
      paymentDue: null,
      deliveryChoice: { courierFeeEgp: '70.00' },
    };
    const api = fakeApi(ARRIVED, { status: 200, body: chosen });
    open();
    await userEvent.click(await screen.findByLabelText(/^Pickup/));
    expect(total()).toContain('1,687 EGP');
    expect(screen.queryByLabelText('Full address')).toBeNull();
    await userEvent.click(screen.getByLabelText(/^Delivery/));
    expect(total()).toContain('1,757 EGP');
    api.order = chosen;
    await click('Choose delivery');
    await waitFor(() =>
      expect(screen.getByLabelText('Full address')).toBeInvalid(),
    );
    expect(api.sent).toHaveLength(0);

    await userEvent.type(
      screen.getByLabelText('Full address'),
      '1 Example Street',
    );
    await click('Choose delivery');
    const card = (await heading('You chose delivery')).closest('section')!;
    expect(card).toHaveTextContent('1,757 EGP');
    expect(api.sent).toEqual([
      {
        path: '/api/v1/orders/GG-7K4M2Q/delivery',
        body: {
          phone: LOGIN.phone,
          deliveryMethod: 'courier',
          address: '1 Example Street',
        },
      },
    ]);
  });

  it('can change to pickup, without counting the old fee', async () => {
    const api = fakeApi(
      {
        ...ON_ITS_WAY,
        status: 'arrived',
        paymentDue: null,
        deliveryChoice: { courierFeeEgp: '70.00' },
      },
      { status: 200, body: ARRIVED },
    );
    open();
    await heading('You chose delivery');
    await click('Change my choice');
    await userEvent.click(screen.getByLabelText(/^Pickup/));
    expect(total()).toContain('1,687 EGP');
    await click('Choose pickup');
    await waitFor(() => expect(api.sent).toHaveLength(1));
    expect(api.sent[0].body).toEqual({
      phone: LOGIN.phone,
      deliveryMethod: 'pickup',
    });
  });

  it('offers only pickup until the delivery fee is set', async () => {
    fakeApi({ ...ARRIVED, deliveryChoice: { courierFeeEgp: null } });
    open();
    expect(await screen.findByLabelText(/^Delivery/)).toBeDisabled();
    expect(screen.getByLabelText(/^Pickup/)).toBeEnabled();
  });

  it('asks nothing when every item was taken off', async () => {
    fakeApi({
      ...ARRIVED,
      price: { ...ARRIVED.price!, itemsTotalEgp: '0.00', totalEgp: '0.00' },
      balanceEgp: '-723.00',
    });
    open();
    const card = (await heading('We owe you 723 EGP')).closest('section')!;
    expect(within(card).queryByRole('radio')).toBeNull();
  });
});

it('opens the order straight from the page after ordering', async () => {
  fakeApi(REQUESTED);
  open(LOGIN, '/order/placed');
  await userEvent.click(screen.getByRole('link', { name: 'See my order' }));
  expect(await heading('Order GG-7K4M2Q')).toBeVisible();
});

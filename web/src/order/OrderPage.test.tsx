import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '../api/query-client.ts';
import { App } from '../App.tsx';

const SETTINGS = {
  depositPercent: '30',
  quoteHours: 24,
  nextBatchDate: null,
};

type Answer = { status: number; body: unknown } | 'no connection';

/** Stands in for the API. `orderAnswers` are given out one by one. */
function fakeApi(...orderAnswers: Answer[]) {
  const orders: { key: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', (path: string, init: RequestInit = {}) => {
    const reply = (body: unknown, status = 200) =>
      Promise.resolve(new Response(JSON.stringify(body), { status }));
    if (path.endsWith('/settings/public')) return reply(SETTINGS);
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    const key = (init.headers as Record<string, string>)['Idempotency-Key'];
    orders.push({ key, body });
    const answer = orderAnswers.shift();
    if (!answer)
      throw new Error('An order was sent that the test expected not.');
    return answer === 'no connection'
      ? Promise.reject(new TypeError('Failed to fetch'))
      : reply(answer.body, answer.status);
  });
  return orders;
}

function open() {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <MemoryRouter initialEntries={['/order']}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const field = (name: string) => screen.getByLabelText(name);
const send = () =>
  userEvent.click(screen.getByRole('button', { name: 'Place order' }));

const CART_LINK =
  'https://onelink.shein.com/65/abc123def456?shc=2_AbCdEfGhIjKlM';
const choose = (kind: 'Single items' | 'A SHEIN cart') =>
  userEvent.click(field(kind));

async function fillIn() {
  await choose('Single items');
  await userEvent.type(field('SHEIN link'), 'https://ar.shein.com/x.html');
  await fillInDetails();
}

async function fillInDetails() {
  await userEvent.type(field('Name'), 'Test Customer');
  await userEvent.type(field('Mobile number'), '01012345678');
  await userEvent.click(field('Alexandria'));
}

describe('The order page', () => {
  beforeEach(() => vi.unstubAllGlobals());

  it('sends the order and shows its number', async () => {
    const orders = fakeApi({ status: 201, body: { orderNumber: 'GG-7K4M2Q' } });
    open();
    await fillIn();
    await send();

    expect(await screen.findByText('GG-7K4M2Q')).toBeVisible();
    expect(orders).toHaveLength(1);
    expect(orders[0].body).toMatchObject({
      contactName: 'Test Customer',
      city: 'alexandria',
      items: [{ sheinUrl: 'https://ar.shein.com/x.html', quantity: 1 }],
    });
    expect(sessionStorage).toHaveLength(0);
  });

  it('asks for a cart or items first, then shows only those fields', async () => {
    const orders = fakeApi();
    open();
    const question = screen.getByRole('group', {
      name: 'What are you sending us?',
    });
    expect(screen.queryByLabelText('SHEIN link')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Cart link')).not.toBeInTheDocument();
    await send();
    await waitFor(() =>
      expect(question).toHaveTextContent('Choose a cart or single items'),
    );
    expect(field('A SHEIN cart')).toHaveFocus();
    expect(orders).toHaveLength(0);

    await choose('A SHEIN cart');
    expect(field('Cart link')).toBeVisible();
    expect(screen.queryByLabelText('SHEIN link')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add another item' }),
    ).not.toBeInTheDocument();
    await choose('Single items');
    expect(field('SHEIN link')).toBeVisible();
    expect(screen.queryByLabelText('Cart link')).not.toBeInTheDocument();
  });

  it('sends a cart link without the items typed before', async () => {
    const orders = fakeApi({ status: 201, body: { orderNumber: 'GG-7K4M2Q' } });
    open();
    // Half an item, which must not hold the cart back.
    await choose('Single items');
    await userEvent.type(field('SHEIN link'), 'not a link');
    await choose('A SHEIN cart');
    await userEvent.type(field('Cart link'), ` ${CART_LINK} `);
    await fillInDetails();
    await send();

    expect(await screen.findByText('GG-7K4M2Q')).toBeVisible();
    expect(orders[0].body).toEqual({
      contactName: 'Test Customer',
      contactPhone: '01012345678',
      city: 'alexandria',
      cartUrl: CART_LINK,
    });
  });

  it('keeps the items when the customer looks at the cart choice', async () => {
    fakeApi();
    open();
    await choose('Single items');
    await userEvent.type(field('Size'), 'M');
    await choose('A SHEIN cart');
    await choose('Single items');
    expect(field('Size')).toHaveValue('M');
  });

  it('refuses a cart link that is not from SHEIN', async () => {
    const orders = fakeApi();
    open();
    await choose('A SHEIN cart');
    await userEvent.type(field('Cart link'), 'https://example.com/cart');
    await fillInDetails();
    await send();
    await waitFor(() => expect(field('Cart link')).toBeInvalid());
    expect(orders).toHaveLength(0);
  });

  it('shows what is missing and sends nothing', async () => {
    const orders = fakeApi();
    open();
    await choose('Single items');
    await send();

    await waitFor(() => expect(field('SHEIN link')).toBeInvalid());
    expect(field('SHEIN link')).toHaveFocus();
    expect(field('Mobile number')).toBeInvalid();
    expect(screen.getByRole('group', { name: 'City' })).toHaveTextContent(
      'Choose your city',
    );
    expect(field('Size')).toBeValid();
    expect(orders).toHaveLength(0);
  });

  it('sends the same key again after a lost connection', async () => {
    const orders = fakeApi('no connection', {
      status: 201,
      body: { orderNumber: 'GG-7K4M2Q' },
    });
    open();
    await fillIn();
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Check your internet',
    );
    await send();

    expect(await screen.findByText('GG-7K4M2Q')).toBeVisible();
    expect(orders[1]).toEqual(orders[0]);
  });

  it('offers a new order when an earlier version was already received', async () => {
    fakeApi({ status: 422, body: {} });
    open();
    await fillIn();
    await send();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'already received',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Start a new order' }),
    );
    expect(field('Name')).toHaveValue('');
  });

  it('shows and asks for no price, and nothing about delivery', async () => {
    fakeApi();
    open();
    await fillIn();
    expect(await screen.findByText(/30% deposit/)).toBeVisible();
    expect(screen.getByText("We'll confirm the price")).toBeVisible();
    expect(screen.queryByLabelText(/price/i)).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('AED');
    expect(document.body).not.toHaveTextContent('EGP ');
    expect(document.body).not.toHaveTextContent(/[0-9] EGP/);
    expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
  });

  it('keeps the other items when one is removed', async () => {
    fakeApi();
    open();
    await choose('Single items');
    const add = screen.getByRole('button', { name: 'Add another item' });
    await userEvent.type(field('Size'), 'first');
    await userEvent.click(add);
    await userEvent.type(screen.getAllByLabelText('Size')[1], 'second');
    await userEvent.click(
      screen.getByRole('button', { name: 'Remove item 1' }),
    );
    expect(field('Size')).toHaveValue('second');
  });

  it('still has what was typed after the page reloads', async () => {
    fakeApi();
    open();
    await userEvent.type(field('Name'), 'Test Customer');
    await waitFor(() => expect(sessionStorage).toHaveLength(1));
    document.body.innerHTML = '';
    open();
    expect(field('Name')).toHaveValue('Test Customer');
  });
});

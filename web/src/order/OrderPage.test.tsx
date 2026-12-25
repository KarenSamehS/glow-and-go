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

async function fillIn() {
  await userEvent.type(field('SHEIN link'), 'https://ar.shein.com/x.html');
  await userEvent.type(field('Original price in AED'), '100');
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

  it('shows what is missing and sends nothing', async () => {
    const orders = fakeApi();
    open();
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

  it('shows no price and asks nothing about delivery', async () => {
    fakeApi();
    open();
    await fillIn();
    expect(await screen.findByText(/30% deposit/)).toBeVisible();
    expect(screen.getByText("We'll confirm the price")).toBeVisible();
    expect(document.body).not.toHaveTextContent('EGP ');
    expect(document.body).not.toHaveTextContent(/[0-9] EGP/);
    expect(screen.queryByLabelText('Address')).not.toBeInTheDocument();
  });

  it('keeps the other items when one is removed', async () => {
    fakeApi();
    open();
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

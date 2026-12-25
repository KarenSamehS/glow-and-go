import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { openDashboard, pricedOrder, Refusal } from '../test-dashboard.tsx';
import type { Batch, BatchItem, BatchProfit } from './batches-api.ts';

const BATCHES = 'GET /admin/batches';
const PROFIT = 'GET /admin/batches/3/profit';
const IN_BATCH = 'GET /admin/orders?batch=3&status=deposit_paid';
const NO_BATCH = 'GET /admin/orders?need=batch';
const ITEMS = 'POST /admin/batches/3/shein-orders/7/items';

const january: Batch = {
  id: 3,
  name: 'January',
  orderDate: '2027-01-10',
  status: 'open',
  notes: null,
  orderCount: 2,
};
const dress: BatchItem = {
  id: 11,
  orderId: 1,
  orderNumber: 'GG-7K4M2Q',
  description: null,
  sheinUrl: 'https://ar.shein.com/dress-p-1.html',
  cartUrl: null,
  size: 'M',
  color: 'Pink',
  quantity: 2,
  removedQuantity: 0,
  removedReason: null,
  toldEgp: '2640.00',
  paidAed: '140.00',
};
const bag: BatchItem = {
  ...dress,
  id: 12,
  orderId: 2,
  orderNumber: 'GG-222222',
  description: 'Brown bag',
  sheinUrl: null,
  cartUrl: 'https://onelink.shein.com/65/cart',
  size: null,
  quantity: 1,
  toldEgp: '990.00',
  paidAed: null,
};
/** The dress is bought. The bag is not. */
const profit: BatchProfit = {
  batch: { id: 3, name: 'January' },
  sheinOrders: [
    {
      id: 7,
      reference: 'First',
      aedToEgp: '14',
      items: [dress],
      toldEgp: '2640.00',
      paidAed: '140.00',
      paidEgp: '1960.00',
    },
  ],
  itemsWithoutSheinOrder: [bag],
  weightCharges: [
    {
      id: 1,
      amountEgp: '300.00',
      note: 'First box',
      createdAt: '2027-01-20T10:00:00.000Z',
    },
  ],
  toldEgp: '3630.00',
  paidEgp: '1960.00',
  weightEgp: '300.00',
  profitEgp: '1370.00',
  isFinal: false,
  missing: { itemsWithoutSheinOrder: 1, paidPrices: 0, rates: 0 },
};
const orders = (...orders: unknown[]) => ({
  orders,
  page: 1,
  pageSize: 20,
  total: orders.length,
});
const open = (answers: Record<string, unknown> = {}) =>
  openDashboard('/admin/batches/3', {
    [BATCHES]: [january],
    [PROFIT]: profit,
    [IN_BATCH]: orders(),
    [NO_BATCH]: orders(),
    ...answers,
  });
const region = async (name: string) =>
  within(await screen.findByRole('region', { name }));

describe('A batch and its profit', () => {
  it('shows what was earned, and what is still missing', async () => {
    open();
    const sum = await region('Profit');
    expect(sum.getByText('3,630 EGP')).toBeVisible();
    expect(sum.getByText('− 1,960 EGP')).toBeVisible();
    expect(sum.getByText('− 300 EGP')).toBeVisible();
    expect(sum.getByText('1,370 EGP')).toBeVisible();
    expect(sum.getByText('Profit so far')).toBeVisible();
    expect(sum.getByText(/1 item is not in a SHEIN order/)).toBeVisible();
  });

  it('calls a loss a loss', async () => {
    open({ [PROFIT]: { ...profit, profitEgp: '-50.00', isFinal: true } });
    const sum = await region('Profit');
    expect(sum.getByText('Loss')).toBeVisible();
    expect(sum.getByText('50 EGP')).toBeVisible();
  });

  it('links every item to SHEIN, or to the cart it is in', async () => {
    open();
    const bought = await region('First');
    expect(bought.getByRole('link', { name: /on SHEIN/ })).toHaveAttribute(
      'href',
      dress.sheinUrl,
    );
    expect(bought.getByText('2,640 EGP', { selector: 'span' })).toBeVisible();
    const toBuy = await region('Still to buy');
    expect(toBuy.getByRole('link', { name: /Brown bag/ })).toHaveAttribute(
      'href',
      bag.cartUrl,
    );
  });

  it('saves the rate and only the paid prices that changed', async () => {
    const { changes } = open({
      [PROFIT]: {
        ...profit,
        sheinOrders: [
          {
            ...profit.sheinOrders[0],
            items: [dress, { ...bag, paidAed: null }],
          },
        ],
        itemsWithoutSheinOrder: [],
      },
      'PATCH /admin/batches/3/shein-orders/7': {},
      [ITEMS]: {},
    });
    const card = await region('First');
    const save = card.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    const rate = card.getByLabelText('1 AED cost you, in EGP');
    await userEvent.clear(rate);
    await userEvent.type(rate, '14.25');
    await userEvent.type(
      card.getByLabelText('Paid for Brown bag, in AED'),
      '60',
    );
    await userEvent.click(save);
    await waitFor(() => expect(changes).toHaveLength(2));
    expect(changes.map(({ body }) => body)).toEqual([
      { aedToEgp: '14.25' },
      { items: [{ id: 12, paidAed: '60' }] },
    ]);
  });

  it('empties a paid price that is cleared, and refuses a wrong one', async () => {
    const { changes } = open({ [ITEMS]: {} });
    const card = await region('First');
    const paid = card.getByLabelText('Paid for Item 1, in AED');
    expect(paid).toHaveValue('140');
    await userEvent.clear(paid);
    await userEvent.type(paid, 'abc');
    await userEvent.click(card.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(paid).toBeInvalid());
    expect(changes).toHaveLength(0);
    await userEvent.clear(paid);
    await userEvent.click(card.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ items: [{ id: 11, paidAed: null }] });
  });

  it('keeps what is typed when another part of the batch is saved', async () => {
    open({ 'DELETE /admin/batches/3/weight-charges/1': profit });
    const card = await region('First');
    const paid = card.getByLabelText('Paid for Item 1, in AED');
    await userEvent.clear(paid);
    await userEvent.type(paid, '150');
    const weight = await region('Weight charges');
    await userEvent.click(weight.getByRole('button', { name: /Delete/ }));
    await userEvent.click(
      weight.getByRole('button', { name: 'Yes, delete it' }),
    );
    await waitFor(() =>
      expect(
        weight.queryByRole('button', { name: 'Yes, delete it' }),
      ).not.toBeInTheDocument(),
    );
    expect(paid).toHaveValue('150');
  });

  it('puts chosen items in a new SHEIN order', async () => {
    const { changes } = open({
      'POST /admin/batches/3/shein-orders': {
        ...profit,
        sheinOrders: [
          ...profit.sheinOrders,
          { ...profit.sheinOrders[0], id: 8, items: [] },
        ],
      },
      'POST /admin/batches/3/shein-orders/8/items': {},
    });
    const toBuy = await region('Still to buy');
    const put = toBuy.getByRole('button', { name: /Put/ });
    expect(put).toBeDisabled();
    await userEvent.click(toBuy.getByRole('checkbox', { name: /Brown bag/ }));
    await userEvent.selectOptions(toBuy.getByLabelText('SHEIN order'), 'new');
    await userEvent.click(put);
    await waitFor(() => expect(changes).toHaveLength(2));
    expect(changes[1]).toMatchObject({
      request: 'POST /admin/batches/3/shein-orders/8/items',
      body: { items: [{ id: 12 }] },
    });
  });

  it('adds weight charges one after another', async () => {
    const { changes } = open({
      'POST /admin/batches/3/weight-charges': profit,
    });
    const weight = await region('Weight charges');
    const amount = weight.getByLabelText('Amount in EGP');
    const add = weight.getByRole('button', { name: 'Add weight charge' });
    await userEvent.click(add);
    expect(changes).toHaveLength(0);
    await userEvent.type(amount, '120.50');
    await userEvent.type(weight.getByLabelText('Note'), 'Second box');
    await userEvent.click(add);
    await waitFor(() => expect(amount).toHaveValue(''));
    expect(changes.map(({ body }) => body)).toEqual([
      { amountEgp: '120.50', note: 'Second box' },
    ]);
  });

  it('marks orders as ordered only once all their items are bought', async () => {
    const { changes } = open({
      [IN_BATCH]: orders(
        pricedOrder({ status: 'deposit_paid', batch: profit.batch }),
        pricedOrder({
          id: 2,
          contactName: 'Nour',
          orderNumber: 'GG-222222',
          status: 'deposit_paid',
          batch: profit.batch,
        }),
      ),
      'POST /admin/orders/1/status': {},
    });
    const ready = await region('Bought, not marked yet');
    expect(ready.getByText(/Mariam/)).toBeVisible();
    expect(ready.queryByText(/Nour/)).not.toBeInTheDocument();
    await userEvent.click(ready.getByRole('button', { name: /Mark ordered/ }));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ status: 'ordered' });
  });

  it('offers paid orders without a batch, but only while it is open', async () => {
    const answers: Record<string, unknown> = {
      [NO_BATCH]: orders(pricedOrder({ status: 'deposit_paid' })),
      'POST /admin/batches/3/orders': {},
      'PATCH /admin/batches/3': {},
    };
    const { changes } = open(answers);
    const free = await region('Paid, but in no batch');
    await userEvent.click(free.getByRole('button', { name: /Add/ }));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ orderIds: [1] });
  });

  it('changes the batch’s status', async () => {
    const { changes } = open({ 'PATCH /admin/batches/3': {} });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Change the batch' }),
    );
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'ordered');
    await userEvent.click(screen.getByRole('button', { name: 'Save batch' }));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toMatchObject({
      name: 'January',
      status: 'ordered',
    });
  });

  it('says why a SHEIN order cannot be deleted', async () => {
    open({
      'DELETE /admin/batches/3/shein-orders/7': new Refusal(
        409,
        'Take its items out first.',
      ),
      [PROFIT]: {
        ...profit,
        sheinOrders: [{ ...profit.sheinOrders[0], items: [] }],
      },
    });
    const card = await region('First');
    await userEvent.click(card.getByRole('button', { name: /Delete/ }));
    await userEvent.click(card.getByRole('button', { name: 'Yes, delete it' }));
    expect(await card.findByText('Take its items out first.')).toBeVisible();
  });
});

describe('The list of batches', () => {
  it('makes a new batch', async () => {
    const { changes } = openDashboard('/admin/batches', {
      [BATCHES]: [january],
      'POST /admin/batches': january,
      [PROFIT]: profit,
      [IN_BATCH]: orders(),
      [NO_BATCH]: orders(),
    });
    expect(
      await screen.findByRole('link', { name: /January/ }),
    ).toHaveAttribute('href', '/admin/batches/3');
    await userEvent.type(screen.getByLabelText('Name'), 'February');
    await userEvent.type(
      screen.getByLabelText('Day you order from SHEIN'),
      '2027-02-10',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Make batch' }));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({
      name: 'February',
      orderDate: '2027-02-10',
    });
  });
});

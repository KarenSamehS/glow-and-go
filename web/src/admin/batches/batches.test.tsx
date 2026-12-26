import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { openDashboard, pricedOrder, Refusal } from '../test-dashboard.tsx';
import type { Batch, BatchItem, BatchProfit } from './batches-api.ts';

const BATCHES = 'GET /admin/batches';
const PROFIT = 'GET /admin/batches/3/profit';
const IN_BATCH = 'GET /admin/orders?batch=3&status=deposit_paid';
const NO_BATCH = 'GET /admin/orders?need=batch';
const COSTS = 'PATCH /admin/batches/3/costs';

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
  paidEgp: '1960.00',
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
  paidEgp: null,
};
/** The dress has a paid price. The bag does not. */
const profit: BatchProfit = {
  batch: { id: 3, name: 'January' },
  aedToEgp: '14',
  items: [dress, bag],
  weightCharges: [
    {
      id: 1,
      amountEgp: '300.00',
      note: 'First box',
      createdAt: '2027-01-20T10:00:00.000Z',
    },
  ],
  toldEgp: '3630.00',
  paidAed: '140.00',
  paidEgp: '1960.00',
  weightEgp: '300.00',
  profitEgp: '1370.00',
  isFinal: false,
  missing: { paidPrices: 1, rate: false },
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
    expect(sum.getByText(/1 item has no AED price/)).toBeVisible();
  });

  it('calls a loss a loss', async () => {
    open({ [PROFIT]: { ...profit, profitEgp: '-50.00', isFinal: true } });
    const sum = await region('Profit');
    expect(sum.getByText('Loss')).toBeVisible();
    expect(sum.getByText('50 EGP')).toBeVisible();
  });

  it('asks for the rate while there is none', async () => {
    open({
      [PROFIT]: {
        ...profit,
        aedToEgp: null,
        items: [{ ...dress, paidEgp: null }],
        paidEgp: null,
        missing: { paidPrices: 0, rate: true },
      },
    });
    const sum = await region('Profit');
    expect(sum.getByText('Not known yet')).toBeVisible();
    expect(sum.getByText(/rate is not typed yet/)).toBeVisible();
  });

  it('shows each item with its link, and what was told and paid', async () => {
    open();
    const items = await region('Items');
    const [first, second] = items.getAllByRole('listitem');
    expect(
      within(first).getByRole('link', { name: /on SHEIN/ }),
    ).toHaveAttribute('href', dress.sheinUrl);
    expect(within(first).getByText('2,640 EGP')).toBeVisible();
    expect(within(first).getByText('1,960 EGP')).toBeVisible();
    // An item of a cart without its own link opens the cart.
    expect(
      within(second).getByRole('link', { name: /Brown bag/ }),
    ).toHaveAttribute('href', bag.cartUrl);
    expect(within(second).queryByText(/1,960/)).not.toBeInTheDocument();
    expect(items.getByText('140 AED = 1,960 EGP')).toBeVisible();
  });

  it('saves the rate and only the paid prices that changed', async () => {
    const { changes } = open({ [COSTS]: {} });
    const card = await region('Items');
    const save = card.getByRole('button', { name: 'Save' });
    expect(save).toBeDisabled();
    const rate = card.getByLabelText('1 AED cost you, in EGP');
    await userEvent.type(
      card.getByLabelText('Paid for Brown bag, in AED'),
      '60',
    );
    // This amount was worked out at the old rate, so it goes once that changes.
    expect(card.getByText('1,960 EGP')).toBeVisible();
    await userEvent.clear(rate);
    await userEvent.type(rate, '14.25');
    expect(card.queryByText('1,960 EGP')).not.toBeInTheDocument();
    await userEvent.click(save);
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({
      aedToEgp: '14.25',
      items: [{ id: 12, paidAed: '60' }],
    });
  });

  it('shows what each item cost in EGP as soon as it is saved', async () => {
    let saved = {
      ...profit,
      aedToEgp: null as string | null,
      items: [{ ...dress, paidAed: null, paidEgp: null } as BatchItem],
    };
    const { changes } = open({
      [PROFIT]: () => saved,
      [COSTS]: () => {
        saved = { ...saved, aedToEgp: '14', items: [dress] };
        return saved;
      },
    });
    const card = await region('Items');
    const save = card.getByRole('button', { name: 'Save' });
    const inItem = () => within(card.getByRole('listitem'));
    await userEvent.type(card.getByLabelText('1 AED cost you, in EGP'), '14');
    await userEvent.type(card.getByLabelText('Paid for Item 1, in AED'), '140');
    expect(inItem().getByText('–')).toBeVisible();
    await userEvent.click(save);
    expect(await inItem().findByText('1,960 EGP')).toBeVisible();
    expect(save).toBeDisabled();

    // What was saved is not sent again with the next change.
    await userEvent.type(card.getByLabelText('Paid for Item 1, in AED'), '.5');
    await userEvent.click(save);
    await waitFor(() => expect(changes).toHaveLength(2));
    expect(changes[1].body).toEqual({ items: [{ id: 11, paidAed: '140.5' }] });
  });

  it('empties a paid price that is cleared, and refuses a wrong one', async () => {
    const { changes } = open({ [COSTS]: {} });
    const card = await region('Items');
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
    const card = await region('Items');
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

  it('writes, changes and empties the notes', async () => {
    const { changes } = open({
      [BATCHES]: [{ ...january, notes: 'Call SHEIN' }],
      'PATCH /admin/batches/3': {},
    });
    const card = await region('Notes');
    const notes = card.getByLabelText('Only you see these');
    const save = card.getByRole('button', { name: 'Save notes' });
    expect(notes).toHaveValue('Call SHEIN');
    expect(save).toBeDisabled();
    await userEvent.type(notes, '{enter}Two boxes');
    await userEvent.click(save);
    await waitFor(() => expect(changes).toHaveLength(1));
    await userEvent.clear(notes);
    await userEvent.type(notes, ' ');
    await userEvent.click(save);
    await waitFor(() => expect(changes).toHaveLength(2));
    expect(changes.map(({ body }) => body)).toEqual([
      { notes: 'Call SHEIN\nTwo boxes' },
      { notes: null },
    ]);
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

  it('marks the paid orders of the batch as ordered', async () => {
    const { changes } = open({
      [IN_BATCH]: orders(
        pricedOrder({ status: 'deposit_paid', batch: profit.batch }),
      ),
      'POST /admin/orders/1/status': {},
    });
    const waiting = await region('Customer orders to buy from SHEIN');
    await userEvent.click(
      waiting.getByRole('button', { name: /Mark ordered/ }),
    );
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ status: 'ordered' });
  });

  it('changes the batch’s status', async () => {
    const { changes } = open({ 'PATCH /admin/batches/3': {} });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Change the order' }),
    );
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'ordered');
    await userEvent.click(screen.getByRole('button', { name: 'Save order' }));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toMatchObject({
      name: 'January',
      status: 'ordered',
    });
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
    await userEvent.click(screen.getByRole('button', { name: 'Make order' }));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({
      name: 'February',
      orderDate: '2027-02-10',
    });
  });

  it('asks for the next batch while paid orders wait for one', async () => {
    openDashboard('/admin/batches', {
      [BATCHES]: [],
      [NO_BATCH]: orders(pricedOrder({ status: 'deposit_paid' })),
    });
    const waiting = await region('Customer orders waiting');
    expect(waiting.getByText(/Make the next order/)).toBeVisible();
    expect(waiting.getByRole('link', { name: /GG-7K4M2Q/ })).toHaveAttribute(
      'href',
      '/admin/orders/1',
    );
  });

  it('says nothing about waiting when every order has a batch', async () => {
    openDashboard('/admin/batches', {
      [BATCHES]: [january],
      [NO_BATCH]: orders(),
    });
    await screen.findByRole('link', { name: /January/ });
    expect(
      screen.queryByRole('region', { name: 'Customer orders waiting' }),
    ).not.toBeInTheDocument();
  });
});

describe('Deleting a batch', () => {
  const DELETE = 'DELETE /admin/batches/3';
  const ask = async () =>
    userEvent.click(
      await screen.findByRole('button', { name: 'Delete this order' }),
    );
  const confirm = () =>
    userEvent.click(screen.getByRole('button', { name: 'Yes, delete it' }));

  it('says what goes and what stays, then goes back to the list', async () => {
    const { changes } = open({ [DELETE]: undefined });
    await ask();
    const question = screen.getByText(/Delete January for good/);
    expect(question).toHaveTextContent('the AED you paid are erased');
    expect(question).toHaveTextContent('Its customer orders are kept');
    expect(changes).toHaveLength(0);
    await confirm();
    expect(
      await screen.findByRole('heading', { name: 'Orders' }),
    ).toBeVisible();
    expect(changes.map(({ request }) => request)).toEqual([DELETE]);
  });

  it('does not mention customer orders when it has none', async () => {
    open({ [BATCHES]: [{ ...january, orderCount: 0 }] });
    await ask();
    expect(screen.getByText(/Delete January for good/)).not.toHaveTextContent(
      'customer orders',
    );
  });

  it('stays and says so when it could not be deleted', async () => {
    open({ [DELETE]: new Refusal(500) });
    await ask();
    await confirm();
    expect(await screen.findByText(/There was no answer/)).toBeVisible();
    expect(screen.getByRole('heading', { name: 'January' })).toBeVisible();
  });
});

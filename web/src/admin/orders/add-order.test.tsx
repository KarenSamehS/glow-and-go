import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  type Call,
  openDashboard,
  pricedOrder,
  Refusal,
} from '../test-dashboard.tsx';
import type { AddOrder } from './add-order-form.ts';

const PREVIEW = 'POST /admin/orders/preview-price';
const ADD = 'POST /admin/orders';
const LINK = 'https://ar.shein.com/dress-p-1.html';
const CART = 'https://onelink.shein.com/65/abc?shc=2_x';

/** 16.5 EGP for 1 AED and a 30% deposit, without any discount. */
function preview({ body }: Call) {
  const { items } = body as Pick<AddOrder, 'items'>;
  const lines = items.map((item) => {
    if (!item.originalPriceAed) return null;
    const suggested = Number(item.originalPriceAed) * 16.5;
    const each =
      Number(item.unitPriceEgp ?? suggested) +
      Number(item.heavySurchargeEgp ?? 0);
    return { suggested, total: each * item.quantity };
  });
  const total = lines.includes(null)
    ? null
    : lines.reduce((sum, line) => sum + line!.total, 0);
  return {
    aedToEgp: '16.5',
    items: lines.map((line) => ({
      suggestedUnitPriceEgp: line && line.suggested.toFixed(2),
      lineTotalEgp: line && line.total.toFixed(2),
    })),
    itemsTotalEgp: total && total.toFixed(2),
    depositEgp: total && (total * 0.3).toFixed(2),
  };
}

const field = (label: string | RegExp) => screen.getByLabelText(label);
const inItem = (number: number) =>
  within(screen.getByRole('group', { name: `Item ${number}` }));
const type = (label: string, text: string) =>
  userEvent.type(field(label), text);

async function openForm(answers: Record<string, unknown> = {}) {
  const opened = openDashboard('/admin/orders/new', {
    [PREVIEW]: preview,
    [ADD]: pricedOrder(),
    'GET /admin/orders/1': pricedOrder(),
    ...answers,
  });
  await screen.findByLabelText('Name');
  return opened;
}
async function fillCustomer() {
  await type('Name', 'Mariam');
  await type('Mobile number', '01012345678');
  await userEvent.click(field('Cairo'));
}
async function fillDress() {
  await userEvent.click(field('Single items'));
  await userEvent.type(inItem(1).getByLabelText('SHEIN link'), LINK);
  await userEvent.type(
    inItem(1).getByLabelText('Original price in AED'),
    '100',
  );
}
const chooseNoDeposit = () =>
  userEvent.click(field(/^No deposit for this customer/));
async function submit() {
  const button = screen.getByRole('button', { name: 'Add customer order' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

describe('Adding a customer order', () => {
  it('opens from the list of customer orders', async () => {
    openDashboard('/admin', {
      'GET /admin/orders?page=1': {
        orders: [],
        page: 1,
        pageSize: 20,
        total: 0,
      },
    });
    await userEvent.click(
      await screen.findByRole('link', { name: 'Add a customer order' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Add a customer order' }),
    ).toBeVisible();
  });

  it('adds an order at the suggested price, with no deposit', async () => {
    const { changes } = await openForm();
    await fillCustomer();
    await fillDress();
    expect(await screen.findByText('1,650 EGP')).toBeVisible();
    expect(inItem(1).getByLabelText('Price in EGP')).toHaveValue('1650');
    await chooseNoDeposit();
    // The total, and all of it is left to pay.
    expect(screen.getAllByText('1,650 EGP')).toHaveLength(2);
    expect(screen.getByText(/goes into your next open order/)).toBeVisible();
    await submit();
    // The new order opens.
    expect(
      await screen.findByRole('heading', { name: 'Mariam' }),
    ).toBeVisible();
    expect(changes).toMatchObject([
      {
        request: ADD,
        body: {
          contactName: 'Mariam',
          contactPhone: '01012345678',
          city: 'cairo',
          discountLimitPercent: '20',
          depositPaidEgp: '0',
          items: [
            {
              sheinUrl: LINK,
              quantity: 1,
              isHeavy: false,
              originalPriceAed: '100',
              discountedPriceAed: '100',
            },
          ],
        },
      },
    ]);
    expect(changes[0].body).not.toHaveProperty('cartUrl');
  });

  it('sends how much was paid, once one of the two is chosen', async () => {
    const { changes } = await openForm();
    await fillCustomer();
    await fillDress();
    await screen.findByText('1,650 EGP');
    expect(screen.queryByLabelText('How much was paid, in EGP')).toBeNull();
    await submit();
    expect(
      await screen.findByText('Choose if the deposit is paid'),
    ).toBeVisible();
    expect(changes).toHaveLength(0);

    await userEvent.click(field('Deposit paid'));
    await submit();
    expect(await screen.findByText('Type the amount in EGP')).toBeVisible();
    expect(changes).toHaveLength(0);

    await type('How much was paid, in EGP', '1700');
    expect(
      await screen.findByText('This must not be more than the total'),
    ).toBeVisible();
    await userEvent.clear(field('How much was paid, in EGP'));
    await type('How much was paid, in EGP', '500');
    expect(screen.getByText('1,150 EGP')).toBeVisible();
    await submit();
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toMatchObject({ depositPaidEgp: '500' });
  });

  it('can leave out the mobile number, but not a wrong one', async () => {
    const { changes } = await openForm();
    await type('Name', 'Mariam');
    await userEvent.click(field('Cairo'));
    await fillDress();
    await screen.findByText('1,650 EGP');
    await chooseNoDeposit();
    await type('Mobile number', '123');
    await submit();
    await waitFor(() => expect(field('Mobile number')).toBeInvalid());
    expect(changes).toHaveLength(0);
    await userEvent.clear(field('Mobile number'));
    await submit();
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).not.toHaveProperty('contactPhone');
  });

  it('takes a typed price, which marks the item heavy', async () => {
    const { changes } = await openForm();
    await fillCustomer();
    await fillDress();
    await screen.findByText('1,650 EGP');
    const price = inItem(1).getByLabelText('Price in EGP');
    await userEvent.clear(price);
    await userEvent.type(price, '2000');
    expect(inItem(1).getByLabelText('Heavy item')).toBeChecked();
    await userEvent.type(inItem(1).getByLabelText('Heavy extra in EGP'), '100');
    expect(await screen.findByText('2,100 EGP')).toBeVisible();
    await chooseNoDeposit();
    await submit();
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toMatchObject({
      items: [
        { isHeavy: true, unitPriceEgp: '2000', heavySurchargeEgp: '100' },
      ],
    });
  });

  it('adds a cart with what is in it', async () => {
    const { changes } = await openForm();
    await fillCustomer();
    await userEvent.click(field('A SHEIN cart'));
    await type('Cart link', CART);
    await userEvent.type(inItem(1).getByLabelText('What it is'), 'Dress');
    await userEvent.type(
      inItem(1).getByLabelText('Original price in AED'),
      '100',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Add another item' }),
    );
    await userEvent.type(inItem(2).getByLabelText('What it is'), 'Bag');
    await userEvent.type(
      inItem(2).getByLabelText('Original price in AED'),
      '60',
    );
    expect(await screen.findByText('2,640 EGP')).toBeVisible();
    await chooseNoDeposit();
    await submit();
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toMatchObject({
      cartUrl: CART,
      items: [{ description: 'Dress' }, { description: 'Bag' }],
    });
  });

  it('says what is missing, and sends nothing', async () => {
    const { changes } = await openForm();
    await submit();
    expect(
      await screen.findByText('Choose a cart or single items'),
    ).toBeVisible();
    expect(screen.getByText("Type the customer's name")).toBeVisible();
    expect(screen.getByText('Choose a city')).toBeVisible();
    await userEvent.click(field('Single items'));
    await submit();
    expect(
      await screen.findByText('Type a price in AED, such as 49.90'),
    ).toBeVisible();
    expect(changes).toHaveLength(0);
  });

  it('says so if the order was already added without the last changes', async () => {
    await openForm({ [ADD]: new Refusal(422) });
    await fillCustomer();
    await fillDress();
    await chooseNoDeposit();
    await submit();
    expect(await screen.findByText(/was already added/)).toBeVisible();
  });
});

it('shows no screenshot for a payment recorded in the dashboard', async () => {
  openDashboard('/admin/orders/1', {
    'GET /admin/orders/1': pricedOrder({
      status: 'deposit_paid',
      paidEgp: '500.00',
      payments: [
        {
          id: 5,
          type: 'deposit',
          status: 'confirmed',
          expectedEgp: '500.00',
          confirmedEgp: '500.00',
          instapayReference: null,
          hasScreenshot: false,
          rejectNote: null,
          submittedAt: '2027-01-05T10:00:00.000Z',
          reviewedBy: 'owner@example.com',
          reviewedAt: '2027-01-05T10:00:00.000Z',
        },
      ],
    }),
  });
  expect(await screen.findByText(/Recorded in the dashboard/)).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'See the screenshot' }),
  ).toBeNull();
});

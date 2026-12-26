import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  type Call,
  newOrder,
  NO_NEEDS,
  openDashboard,
  pricedOrder,
  Refusal,
} from '../test-dashboard.tsx';
import type {
  AdminOrder,
  ConfirmPrice,
  OrderPayment,
  PricePreview,
} from './orders-api.ts';

const ORDER = 'GET /admin/orders/1';
const PREVIEW = 'POST /admin/orders/1/preview-price';
const CONFIRM = 'POST /admin/orders/1/confirm-price';
const STATUS = 'POST /admin/orders/1/status';

const open = (order: AdminOrder, answers: Record<string, unknown> = {}) =>
  openDashboard('/admin/orders/1', { [ORDER]: order, ...answers });
const button = (name: string | RegExp) => screen.findByRole('button', { name });
const retype = async (field: HTMLElement, text: string) => {
  await userEvent.clear(field);
  await userEvent.type(field, text);
};

/** The order as the customer sends it: links, and no SHEIN prices. */
function unpricedOrder(): AdminOrder {
  const order = newOrder({ estimatedItemsEgp: null });
  order.items = order.items.map((item) => ({
    ...item,
    originalPriceAed: null,
    discountedPriceAed: null,
    suggestedUnitPriceEgp: null,
  }));
  return order;
}

/** The same for that order: an item has no price until its AED price is sent. */
function unpricedPreview(call: Call): PricePreview {
  const { items } = call.body as ConfirmPrice;
  const all = preview(call);
  const isMissing = items.map(
    ({ originalPriceAed }) => originalPriceAed === undefined,
  );
  return {
    ...all,
    items: all.items.map((item, index) =>
      isMissing[index]
        ? { id: item.id, suggestedUnitPriceEgp: null, lineTotalEgp: null }
        : item,
    ),
    ...(isMissing.includes(true) && { itemsTotalEgp: null, depositEgp: null }),
  };
}

/** Suggests 1,320 and 990 EGP, or 1,155 for the dress at a 30% limit. */
function preview({ body }: Call): PricePreview {
  const { items, discountLimitPercent } = body as ConfirmPrice;
  const suggested = [discountLimitPercent === '30' ? 1155 : 1320, 990];
  const lines = items.map(
    (item, index) =>
      Number(item.unitPriceEgp ?? suggested[index]) +
      Number(item.heavySurchargeEgp ?? 0),
  );
  const total = lines[0] + lines[1];
  return {
    aedToEgp: '16.5',
    items: items.map(({ id }, index) => ({
      id,
      suggestedUnitPriceEgp: `${suggested[index]}.00`,
      lineTotalEgp: `${lines[index]}.00`,
    })),
    itemsTotalEgp: `${total}.00`,
    depositEgp: `${Math.round(total * 0.3)}.00`,
  };
}

describe('Setting the price of an order', () => {
  const openForm = (order = newOrder()) =>
    open(order, { [PREVIEW]: preview, [CONFIRM]: pricedOrder() });
  const price = (item: number) =>
    within(screen.getByRole('group', { name: `Item ${item}` })).getByLabelText(
      'Price in EGP',
    );
  const heavy = (item: number) =>
    within(screen.getByRole('group', { name: `Item ${item}` })).getByLabelText(
      'Heavy item',
    );
  const confirm = async () => {
    const confirm = await button('Confirm price');
    await waitFor(() => expect(confirm).toBeEnabled());
    await userEvent.click(confirm);
  };

  it('confirms the suggested prices as they are', async () => {
    const { changes } = openForm();
    expect(await screen.findByText('2,310 EGP')).toBeVisible();
    expect(price(1)).toHaveValue('1320');
    expect(screen.getByText('693 EGP')).toBeVisible();
    await confirm();
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0]).toMatchObject({
      request: CONFIRM,
      body: {
        items: [
          { id: 11, isHeavy: false },
          { id: 12, isHeavy: false },
        ],
        discountLimitPercent: '20',
      },
    });
  });

  it('marks an item heavy when its price is typed', async () => {
    const { changes } = openForm();
    await screen.findByText('2,310 EGP');
    await retype(price(2), '1500');
    expect(heavy(2)).toBeChecked();
    expect(heavy(1)).not.toBeChecked();
    await userEvent.type(screen.getByLabelText(/Heavy extra/), '100');
    expect(await screen.findByText('2,920 EGP')).toBeVisible();
    await confirm();
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toMatchObject({
      items: [
        { id: 11, isHeavy: false },
        {
          id: 12,
          isHeavy: true,
          unitPriceEgp: '1500',
          heavySurchargeEgp: '100',
        },
      ],
    });
  });

  it('goes back to the suggestion when the heavy mark is taken off', async () => {
    openForm();
    await screen.findByText('2,310 EGP');
    await retype(price(2), '1500');
    await userEvent.click(heavy(2));
    expect(price(2)).toHaveValue('990');
  });

  it('follows another discount limit, apart from typed prices', async () => {
    openForm();
    await screen.findByText('2,310 EGP');
    await retype(price(2), '1500');
    await retype(screen.getByLabelText(/Most discount/), '30');
    await waitFor(() => expect(price(1)).toHaveValue('1155'));
    expect(price(2)).toHaveValue('1500');
    expect(await screen.findByText('2,655 EGP')).toBeVisible();
  });

  it('cannot confirm while a price is empty', async () => {
    openForm();
    await screen.findByText('2,310 EGP');
    await userEvent.clear(price(1));
    expect(await button('Confirm price')).toBeDisabled();
  });

  it('corrects a SHEIN price that was typed wrong', async () => {
    const { changes } = openForm();
    await screen.findByText('2,310 EGP');
    const dress = within(screen.getByRole('group', { name: 'Item 1' }));
    await userEvent.click(
      dress.getByRole('button', { name: "Correct SHEIN's price" }),
    );
    await retype(dress.getByLabelText('Original price in AED'), '80');
    await confirm();
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toMatchObject({
      items: [
        { id: 11, originalPriceAed: '80', discountedPriceAed: '50' },
        { id: 12 },
      ],
    });
  });

  describe('when SHEIN’s prices are not typed yet', () => {
    const openUnpriced = () =>
      open(unpricedOrder(), {
        [PREVIEW]: unpricedPreview,
        [CONFIRM]: pricedOrder(),
      });
    const item = (number: number) =>
      within(screen.getByRole('group', { name: `Item ${number}` }));
    const typeAed = (number: number, original: string, discounted = '') =>
      userEvent
        .type(item(number).getByLabelText('Original price in AED'), original)
        .then(() =>
          discounted
            ? userEvent.type(
                item(number).getByLabelText('Price after discount in AED'),
                discounted,
              )
            : undefined,
        );

    it('asks for them, and suggests each price once its item has one', async () => {
      const { changes } = openUnpriced();
      const confirmButton = await button('Confirm price');
      expect(price(1)).toHaveValue('');
      expect(confirmButton).toBeDisabled();

      await typeAed(1, '100', '50');
      await waitFor(() => expect(price(1)).toHaveValue('1320'));
      expect(price(2)).toHaveValue('');
      expect(confirmButton).toBeDisabled();

      await typeAed(2, '60');
      expect(await screen.findByText('2,310 EGP')).toBeVisible();
      await confirm();
      await waitFor(() => expect(changes).toHaveLength(1));
      expect(changes[0].body).toEqual({
        items: [
          {
            id: 11,
            isHeavy: false,
            originalPriceAed: '100',
            discountedPriceAed: '50',
          },
          {
            id: 12,
            isHeavy: false,
            originalPriceAed: '60',
            discountedPriceAed: '60',
          },
        ],
        discountLimitPercent: '20',
      });
    });

    it('still suggests a price for an item already marked heavy', async () => {
      openUnpriced();
      await button('Confirm price');
      await userEvent.click(heavy(2));
      await typeAed(2, '60');
      await waitFor(() => expect(price(2)).toHaveValue('990'));
      expect(heavy(2)).toBeChecked();
    });

    it('takes the suggestion away with the price it came from', async () => {
      openUnpriced();
      await button('Confirm price');
      await typeAed(1, '100');
      await waitFor(() => expect(price(1)).toHaveValue('1320'));
      await userEvent.clear(item(1).getByLabelText('Original price in AED'));
      await waitFor(() => expect(price(1)).toHaveValue(''));
    });

    it('says when the discounted price is above the original', async () => {
      openUnpriced();
      await button('Confirm price');
      await typeAed(1, '100', '101');
      expect(item(1).getByText(/must not be more/)).toBeVisible();
    });

    it('shows no AED price in the list of items', async () => {
      openUnpriced();
      const list = within(await screen.findByRole('region', { name: 'Items' }));
      expect(list.getAllByText('No price yet')).toHaveLength(2);
    });
  });

  it('says why the API refused', async () => {
    open(newOrder(), {
      [PREVIEW]: preview,
      [CONFIRM]: new Refusal(409, 'The customer already sent a payment.'),
    });
    await screen.findByText('2,310 EGP');
    await confirm();
    expect(
      await screen.findByText('The customer already sent a payment.'),
    ).toBeVisible();
  });
});

describe('Moving an order along', () => {
  it('waits for the deposit, and lets the price change until it is sent', async () => {
    open(pricedOrder(), { [PREVIEW]: preview });
    expect(await screen.findByText(/693 EGP deposit/)).toBeVisible();
    await userEvent.click(await button('Change the price'));
    expect(await button('Confirm price')).toBeVisible();
  });

  it('points at a payment that waits to be checked', async () => {
    open(pricedOrder({ paymentInReview: true }));
    expect(
      await screen.findByRole('link', { name: 'Check the payment' }),
    ).toHaveAttribute('href', '/admin/payments');
    expect(
      screen.queryByRole('button', { name: 'Change the price' }),
    ).not.toBeInTheDocument();
  });

  it('asks for a batch before the order goes to SHEIN', async () => {
    const { changes } = open(pricedOrder({ status: 'deposit_paid' }), {
      'GET /admin/batches': [
        batch({ id: 2, name: 'December', status: 'ordered' }),
        batch({ id: 3, name: 'January' }),
      ],
      'PATCH /admin/orders/1': {},
    });
    const choice = await screen.findByLabelText('Order');
    expect(choice).not.toHaveTextContent('December');
    await userEvent.selectOptions(choice, '3');
    await userEvent.click(await button('Add to order'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ batchId: 3 });
  });

  it('moves an order to another open batch', async () => {
    const { changes } = open(
      pricedOrder({
        status: 'deposit_paid',
        batch: { id: 3, name: 'January' },
      }),
      {
        'GET /admin/batches': [
          batch({ id: 3, name: 'January' }),
          batch({ id: 4, name: 'February' }),
        ],
        'PATCH /admin/orders/1': {},
      },
    );
    await userEvent.click(await button('Move to another order'));
    const choice = await screen.findByLabelText('Order');
    expect(choice).not.toHaveTextContent('January');
    await userEvent.click(await button('Move it'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ batchId: 4 });
  });

  it('sets the Cairo fee by weight before marking it arrived', async () => {
    const { changes } = open(
      pricedOrder({
        status: 'ordered',
        city: 'cairo',
        batch: { id: 3, name: 'January' },
      }),
      { 'PATCH /admin/orders/1': {}, [STATUS]: {} },
    );
    const arrived = await button('Mark arrived');
    expect(arrived).toBeDisabled();
    await userEvent.click(await screen.findByLabelText(/2 to 5 kg/));
    await userEvent.click(arrived);
    await waitFor(() => expect(changes).toHaveLength(2));
    expect(changes.map(({ request, body }) => [request, body])).toEqual([
      ['PATCH /admin/orders/1', { courierFeeEgp: '190' }],
      [STATUS, { status: 'arrived' }],
    ]);
  });

  it('takes a typed fee above 5 kg', async () => {
    const { changes } = open(
      pricedOrder({ status: 'ordered', city: 'cairo' }),
      { 'PATCH /admin/orders/1': {}, [STATUS]: {} },
    );
    await userEvent.click(await screen.findByLabelText(/Above 5 kg/));
    const arrived = await button('Mark arrived');
    expect(arrived).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Delivery fee in EGP'), '260');
    await userEvent.click(arrived);
    await waitFor(() => expect(changes).toHaveLength(2));
    expect(changes[0].body).toEqual({ courierFeeEgp: '260' });
  });

  it('marks an Alexandria order arrived without asking for a weight', async () => {
    const { changes } = open(pricedOrder({ status: 'ordered' }), {
      [STATUS]: {},
    });
    await userEvent.click(await button('Mark arrived'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ status: 'arrived' });
  });

  it.each([
    ['courier', 'Mark out for delivery', 'out_for_delivery'],
    ['pickup', 'Mark ready for pickup', 'ready_for_pickup'],
  ] as const)('sends it by %s', async (deliveryMethod, name, status) => {
    const { changes } = open(
      pricedOrder({ status: 'arrived', deliveryMethod }),
      { [STATUS]: {} },
    );
    await userEvent.click(await button(name));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ status });
  });

  it('is delivered only once the balance is paid', async () => {
    const answers: Record<string, unknown> = {
      [ORDER]: pricedOrder({
        status: 'out_for_delivery',
        deliveryMethod: 'courier',
        paidEgp: '693.00',
        balanceEgp: '1617.00',
      }),
    };
    openDashboard('/admin/orders/1', answers);
    expect(
      await screen.findByText(/pays the remaining 1,617 EGP/),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Mark delivered' }),
    ).not.toBeInTheDocument();
  });

  it('asks once more before cancelling', async () => {
    const { changes } = open(newOrder(), { [PREVIEW]: preview, [STATUS]: {} });
    await userEvent.click(await button('Cancel this customer order'));
    expect(changes).toHaveLength(0);
    await userEvent.click(await button('Yes, cancel it'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ status: 'cancelled' });
  });

  it('records money sent back', async () => {
    const { changes } = open(
      pricedOrder({
        status: 'cancelled',
        paidEgp: '693.00',
        balanceEgp: '-693.00',
      }),
      { 'POST /admin/orders/1/refunds': {} },
    );
    expect(await screen.findByText('You owe Mariam 693 EGP')).toBeVisible();
    const record = await button('Record the refund');
    await userEvent.click(record);
    expect(changes).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Reason'), 'Out of stock');
    await userEvent.type(
      screen.getByLabelText('InstaPay reference'),
      'TEST1234',
    );
    await userEvent.click(record);
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({
      amountEgp: '693',
      reason: 'Out of stock',
      instapayReference: 'TEST1234',
    });
    // If some is still owed, the next one starts empty.
    await waitFor(() =>
      expect(screen.getByLabelText('InstaPay reference')).toHaveValue(''),
    );
  });
});

describe('Deleting an order', () => {
  const DELETE = 'DELETE /admin/orders/1';
  const LIST = 'GET /admin/orders?page=1';
  const noOrders = { orders: [], page: 1, pageSize: 20, total: 0 };
  const askToDelete = async () =>
    userEvent.click(await button('Delete this customer order'));

  it('asks once more, then goes back to the list', async () => {
    const { changes } = open(newOrder({ status: 'cancelled' }), {
      [DELETE]: undefined,
      [LIST]: noOrders,
    });
    await askToDelete();
    expect(screen.getByText(/You cannot get it back/)).not.toHaveTextContent(
      /paid|payment|profit/,
    );
    expect(changes).toHaveLength(0);
    await userEvent.click(await button('Yes, delete it'));
    expect(
      await screen.findByRole('heading', { name: 'Customer orders' }),
    ).toBeVisible();
    expect(changes.map(({ request }) => request)).toEqual([DELETE]);
  });

  it('warns about confirmed money and the profit', async () => {
    const order = pricedOrder({
      status: 'ordered',
      paidEgp: '693.00',
      batch: { id: 3, name: 'January' },
      payments: [payment('confirmed')],
    });
    const { changes } = open(order, {
      [`${DELETE}?evenIfPaid=true`]: undefined,
      [LIST]: noOrders,
    });
    await askToDelete();
    const question = screen.getByText(/You cannot get it back/);
    expect(question).toHaveTextContent('Mariam paid 693 EGP');
    expect(question).toHaveTextContent('The profit of January changes');
    await userEvent.click(await button('Yes, delete it'));
    await waitFor(() => expect(changes).toHaveLength(1));
  });

  it('warns about a payment that came in meanwhile, and stays', async () => {
    const answers: Record<string, unknown> = {
      [ORDER]: pricedOrder(),
      [DELETE]: () => {
        answers[ORDER] = pricedOrder({
          paymentInReview: true,
          payments: [payment('pending')],
        });
        return new Refusal(409, 'The customer sent a payment.');
      },
    };
    openDashboard('/admin/orders/1', answers);
    await askToDelete();
    await userEvent.click(await button('Yes, delete it'));
    expect(
      await screen.findByText('The customer sent a payment.'),
    ).toBeVisible();
    await askToDelete();
    expect(screen.getByText(/You cannot get it back/)).toHaveTextContent(
      'a payment that you have not checked yet',
    );
  });
});

function payment(status: 'pending' | 'confirmed'): OrderPayment {
  return {
    id: 5,
    type: 'deposit',
    status,
    expectedEgp: '693.00',
    confirmedEgp: status === 'confirmed' ? '693.00' : null,
    instapayReference: 'TEST1234',
    hasScreenshot: true,
    rejectNote: null,
    submittedAt: '2027-01-05T12:00:00.000Z',
    reviewedBy: null,
    reviewedAt: null,
  };
}

describe('The items of an order', () => {
  it('takes pieces off, counting the ones already gone', async () => {
    const order = pricedOrder({ status: 'ordered' });
    order.items[0] = {
      ...order.items[0],
      quantity: 3,
      removedQuantity: 1,
      removedReason: 'out_of_stock',
    };
    const { changes } = open(order, {
      'POST /admin/orders/1/items/11/remove': {},
    });
    await userEvent.click(
      (await screen.findAllByRole('button', { name: 'Take item 1 off' }))[0],
    );
    // Wrong and damaged can only be known once it has arrived.
    expect(screen.getByLabelText('Reason')).not.toHaveTextContent('Damaged');
    await userEvent.selectOptions(screen.getByLabelText('Pieces'), '2');
    await userEvent.click(await button('Take off'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({
      removedQuantity: 3,
      reason: 'out_of_stock',
    });
  });

  it.each(['arrived', 'out_for_delivery', 'ready_for_pickup'] as const)(
    'offers to take off a wrong or damaged item once %s',
    async (status) => {
      open(pricedOrder({ status }));
      expect((await screen.findAllByText('Wrong or damaged'))[0]).toBeVisible();
      expect(screen.queryByText('Out of stock')).not.toBeInTheDocument();
    },
  );

  it('enters the items of a cart, then sets their prices', async () => {
    const cart = newOrder({
      cartUrl: 'https://onelink.shein.com/65/cart',
      items: [],
      estimatedItemsEgp: null,
    });
    const { changes } = open(cart, {
      'PUT /admin/orders/1/cart-items': {},
    });
    expect(
      await screen.findByRole('link', { name: 'Open the cart' }),
    ).toHaveAttribute('href', cart.cartUrl);
    expect(
      screen.queryByRole('button', { name: 'Confirm price' }),
    ).not.toBeInTheDocument();
    await userEvent.click(await button('Save the items'));
    expect(changes).toHaveLength(0);
    expect(screen.getByLabelText('What it is')).toBeInvalid();

    await userEvent.type(screen.getByLabelText('What it is'), 'Pink dress');
    await userEvent.type(screen.getByLabelText('Original price in AED'), '100');
    await userEvent.type(screen.getByLabelText('Price after discount'), '50');
    await userEvent.click(await button('Save the items'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({
      items: [
        {
          description: 'Pink dress',
          quantity: 1,
          originalPriceAed: '100',
          discountedPriceAed: '50',
        },
      ],
    });
  });

  it('warns that changing a priced cart takes the price back', async () => {
    const order = pricedOrder({ cartUrl: 'https://onelink.shein.com/65/cart' });
    order.items = order.items.map((item) => ({
      ...item,
      description: `Thing ${item.id}`,
    }));
    open(order);
    await userEvent.click(await button('Change the cart items'));
    expect(
      screen.getByText(/loses this price until you confirm it again/),
    ).toBeVisible();
    expect(screen.getAllByLabelText('What it is')[0]).toHaveValue('Thing 11');
  });
});

describe('A customer who pays no deposit', () => {
  const SKIP = 'POST /admin/orders/1/skip-deposit';
  const ASK = 'POST /admin/orders/1/ask-deposit';
  const skipped = (change: Partial<AdminOrder> = {}) => {
    const order = pricedOrder({ status: 'deposit_paid', ...change });
    order.price!.depositEgp = '0.00';
    return order;
  };
  const step = () => screen.findByRole('region', { name: 'Next step' });

  it('goes ahead only after a second yes', async () => {
    const { changes } = open(pricedOrder(), { [SKIP]: {} });
    await userEvent.click(await button('No deposit for this customer'));
    expect(changes).toHaveLength(0);
    expect(
      screen.getByText(/goes ahead now.*pays all 2,310 EGP.*when it arrives/),
    ).toBeVisible();
    await userEvent.click(await button('Yes, no deposit'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].request).toBe(SKIP);
  });

  it('says why it cannot be done', async () => {
    open(pricedOrder(), {
      [SKIP]: new Refusal(409, 'The customer already sent a payment.'),
    });
    await userEvent.click(await button('No deposit for this customer'));
    await userEvent.click(await button('Yes, no deposit'));
    expect(
      await screen.findByText(/The customer already sent a payment/),
    ).toBeVisible();
  });

  it.each([
    ['no price', newOrder()],
    ['an expired price', pricedOrder({ quoteExpired: true })],
    ['a paid deposit', pricedOrder({ status: 'deposit_paid' })],
  ])('is not offered with %s', async (_name, order) => {
    open(order, {
      [PREVIEW]: {
        aedToEgp: '16.5',
        items: [],
        itemsTotalEgp: null,
        depositEgp: null,
      },
    });
    await step();
    expect(
      screen.queryByRole('button', { name: 'No deposit for this customer' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Ask for the deposit after all' }),
    ).not.toBeInTheDocument();
  });

  it('never says that the deposit was paid', async () => {
    open(
      skipped({
        history: [
          ...newOrder().history,
          {
            fromStatus: 'quoted',
            toStatus: 'deposit_paid',
            changedBy: 'owner@example.com',
            note: 'No deposit needed',
            at: '2027-01-05T12:00:00.000Z',
          },
        ],
      }),
    );
    await step();
    expect(screen.queryByText('Deposit paid')).not.toBeInTheDocument();
    expect(screen.getAllByText('No deposit').length).toBeGreaterThan(1);
  });

  it('can be asked for the deposit after all', async () => {
    const { changes } = open(skipped(), { [ASK]: {} });
    await userEvent.click(await button('Ask for the deposit after all'));
    await userEvent.click(await button('Yes, ask for it'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].request).toBe(ASK);
  });

  it('pays the whole amount at the end, not the rest', async () => {
    open(skipped({ status: 'out_for_delivery' }));
    expect(await step()).toHaveTextContent('Mariam pays 2,310 EGP now');
  });
});

describe('Recording a payment', () => {
  const RECORD = 'POST /admin/orders/1/payments';
  const amount = () => screen.getByLabelText('How much was paid, in EGP');

  it('says that an unpaid order is in no order, and records its deposit', async () => {
    const { changes } = open(pricedOrder(), { [RECORD]: {} });
    expect(await screen.findByText(/It is in no order yet/)).toBeVisible();
    await userEvent.click(await button('Record a payment'));
    expect(
      screen.getByText(/counts as the deposit.*into your next open order/),
    ).toBeVisible();
    await userEvent.type(amount(), '2311');
    await userEvent.click(await button('Save payment'));
    expect(
      await screen.findByText('Type an amount up to 2,310 EGP'),
    ).toBeVisible();
    expect(changes).toHaveLength(0);

    await retype(amount(), '500');
    await userEvent.click(await button('Save payment'));
    await waitFor(() =>
      expect(changes).toMatchObject([
        { request: RECORD, body: { amountEgp: '500' } },
      ]),
    );
    // The form closes once it is saved.
    expect(await button('Record a payment')).toBeVisible();
  });

  it('records the rest, and says why it cannot', async () => {
    open(
      pricedOrder({
        status: 'out_for_delivery',
        paidEgp: '500.00',
        balanceEgp: '1810.00',
      }),
      { [RECORD]: new Refusal(409, 'A payment is waiting.') },
    );
    await userEvent.click(await button('Record a payment'));
    expect(screen.queryByText(/counts as the deposit/)).toBeNull();
    await userEvent.type(amount(), '1810');
    await userEvent.click(await button('Save payment'));
    expect(await screen.findByText('A payment is waiting.')).toBeVisible();
    expect(amount()).toHaveValue('1810');
  });

  it('takes a late deposit at the price that expired', async () => {
    open(pricedOrder({ quoteExpired: true }));
    await userEvent.click(await button('Record a payment'));
    expect(screen.getByText(/keeps the price that expired/)).toBeVisible();
  });

  it.each([
    ['without a price', newOrder()],
    ['while a payment waits', pricedOrder({ paymentInReview: true })],
    [
      'once everything is paid',
      pricedOrder({ status: 'ordered', balanceEgp: '0.00' }),
    ],
  ])('is not offered %s', async (_name, order) => {
    open(order);
    await screen.findByRole('heading', { name: order.contactName });
    expect(
      screen.queryByRole('button', { name: 'Record a payment' }),
    ).toBeNull();
  });
});

describe('A customer order without a mobile number', () => {
  it('offers no WhatsApp message, and takes the number later', async () => {
    const { changes } = open(
      pricedOrder({ status: 'arrived', contactPhone: null }),
      { 'PATCH /admin/orders/1': {} },
    );
    expect(await screen.findByText('No mobile number')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Open WhatsApp' })).toBeNull();
    expect(screen.getByText(/can't track this order/)).toBeVisible();

    await userEvent.click(await button('Change details'));
    // The rest can change while there is still no number.
    await retype(screen.getByLabelText('Name'), 'Mariam Adel');
    await userEvent.click(await button('Save details'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ contactName: 'Mariam Adel' });

    await userEvent.click(await button('Change details'));
    await userEvent.type(screen.getByLabelText('Mobile number'), '01012345678');
    await userEvent.click(await button('Save details'));
    await waitFor(() => expect(changes).toHaveLength(2));
    expect(changes[1].body).toEqual({ contactPhone: '01012345678' });
  });

  it('cannot lose a number it has', async () => {
    const { changes } = open(pricedOrder());
    await userEvent.click(await button('Change details'));
    await userEvent.clear(screen.getByLabelText('Mobile number'));
    await userEvent.click(await button('Save details'));
    await waitFor(() =>
      expect(screen.getByLabelText('Mobile number')).toBeInvalid(),
    );
    expect(changes).toHaveLength(0);
  });
});

describe('The customer', () => {
  it('sends only what was changed', async () => {
    const { changes } = open(pricedOrder(), { 'PATCH /admin/orders/1': {} });
    await userEvent.click(await button('Change details'));
    await retype(screen.getByLabelText('Name'), 'Mariam Adel');
    await userEvent.click(await button('Save details'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ contactName: 'Mariam Adel' });
  });

  it('chooses delivery for a customer who asked by message', async () => {
    const { changes } = open(pricedOrder({ status: 'arrived' }), {
      'PATCH /admin/orders/1': {},
    });
    await userEvent.click(await button('Change details'));
    await userEvent.selectOptions(
      screen.getByLabelText('Delivery or pickup'),
      'courier',
    );
    await userEvent.click(await button('Save details'));
    expect(changes).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Address'), '1 Test Street');
    await userEvent.click(await button('Save details'));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({
      deliveryMethod: 'courier',
      address: '1 Test Street',
    });
  });

  it('opens WhatsApp with the message, as Karen edited it', async () => {
    open(pricedOrder());
    const text = await screen.findByLabelText('Message');
    await retype(text, 'Hello');
    expect(screen.getByRole('link', { name: 'Open WhatsApp' })).toHaveAttribute(
      'href',
      'https://wa.me/201012345678?text=Hello',
    );
  });
});

describe('The orders list', () => {
  const LIST = 'GET /admin/orders?page=1';
  const found = (...orders: AdminOrder[]) => ({
    orders,
    page: 1,
    pageSize: 20,
    total: orders.length,
  });

  it('shows what needs doing, and filters by it', async () => {
    openDashboard('/admin', {
      'GET /admin/orders/needs': { ...NO_NEEDS, price: 2 },
      [LIST]: found(pricedOrder({ contactName: 'Nour' }), newOrder()),
      'GET /admin/orders?page=1&need=price': found(newOrder()),
    });
    expect(await screen.findByRole('link', { name: /Nour/ })).toHaveTextContent(
      '2,310 EGP',
    );
    await userEvent.click(await button(/2\s*to price/));
    await waitFor(() =>
      expect(
        screen.queryByRole('link', { name: /Nour/ }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('link', { name: /Mariam/ })).toHaveAttribute(
      'href',
      '/admin/orders/1',
    );
  });

  it('starts again at page 1 when a filter changes', async () => {
    const { reads } = openDashboard('/admin?page=2', {
      'GET /admin/orders?page=2': { ...found(newOrder()), page: 2, total: 21 },
      'GET /admin/orders?page=1&status=quoted': found(),
    });
    await screen.findByRole('link', { name: /Mariam/ });
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'quoted');
    expect(await screen.findByText(/No customer orders/)).toBeVisible();
    expect(reads.at(-1)?.request).toBe(
      'GET /admin/orders?page=1&status=quoted',
    );
  });

  it('says that a cart still needs its items', async () => {
    openDashboard('/admin', {
      [LIST]: found(
        newOrder({
          cartUrl: 'https://onelink.shein.com/65/cart',
          estimatedItemsEgp: null,
        }),
      ),
    });
    expect(await screen.findByText('Enter the cart items')).toBeVisible();
  });
});

function batch(change: object) {
  return {
    id: 3,
    name: 'January',
    orderDate: '2027-01-10',
    status: 'open',
    notes: null,
    orderCount: 0,
    ...change,
  };
}

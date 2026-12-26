import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { openDashboard, pricedOrder, Refusal } from '../test-dashboard.tsx';
import type { AdminPayment } from './payments-api.ts';

const LIST = 'GET /admin/payments?page=1';
const SCREENSHOT = 'GET /admin/payments/5/screenshot';
const IMAGE = { url: 'data:image/png;base64,AAAA' };

const waiting: AdminPayment = {
  id: 5,
  type: 'deposit',
  status: 'pending',
  expectedEgp: '693.00',
  confirmedEgp: null,
  instapayReference: null,
  hasScreenshot: true,
  rejectNote: null,
  submittedAt: '2027-01-05T12:00:00.000Z',
  reviewedBy: null,
  reviewedAt: null,
  order: {
    id: 1,
    orderNumber: 'GG-7K4M2Q',
    contactName: 'Mariam',
    contactPhone: '+201012345678',
  },
};
const checked: AdminPayment = {
  ...waiting,
  id: 4,
  status: 'confirmed',
  confirmedEgp: '500.00',
  order: { ...waiting.order, id: 2, contactName: 'Nour' },
};
const list = (...payments: AdminPayment[]) => ({
  payments,
  page: 1,
  pageSize: 20,
  total: payments.length,
});
const open = (answers: Record<string, unknown> = {}) =>
  openDashboard('/admin/payments', {
    [LIST]: list(waiting, checked),
    [SCREENSHOT]: IMAGE,
    ...answers,
  });

describe('Checking payments', () => {
  it('shows the screenshot and confirms what arrived', async () => {
    const { changes } = open({ 'POST /admin/payments/5/confirm': {} });
    const payment = within(
      await screen.findByRole('region', { name: 'Payment from Mariam' }),
    );
    expect(await payment.findByAltText('Payment screenshot')).toHaveAttribute(
      'src',
      IMAGE.url,
    );
    expect(payment.queryByText(/Reference/)).toBeNull();
    expect(screen.getByText(/already counted the same transfer/)).toBeVisible();
    const amount = payment.getByLabelText('Amount you received, in EGP');
    expect(amount).toHaveValue('693');
    await userEvent.clear(amount);
    await userEvent.type(amount, '600.5');
    await userEvent.click(
      payment.getByRole('button', { name: 'Confirm payment' }),
    );
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0]).toMatchObject({
      request: 'POST /admin/payments/5/confirm',
      body: { confirmedEgp: '600.5' },
    });
  });

  it('shows the reference of a payment from when customers typed it', async () => {
    open({ [LIST]: list({ ...waiting, instapayReference: 'TEST1234' }) });
    expect(await screen.findByText('TEST1234')).toBeVisible();
  });

  it('rejects only with a note, which the customer sees', async () => {
    const { changes } = open({ 'POST /admin/payments/5/reject': {} });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Reject' }),
    );
    const note = screen.getByLabelText(/The customer sees this/);
    const reject = screen.getByRole('button', { name: 'Reject payment' });
    await userEvent.clear(note);
    await userEvent.click(reject);
    expect(note).toBeInvalid();
    expect(changes).toHaveLength(0);
    await userEvent.type(note, 'It did not arrive.');
    await userEvent.click(reject);
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ note: 'It did not arrive.' });
  });

  it('lists the ones checked before, with what really arrived', async () => {
    open();
    const row = await screen.findByRole('link', { name: /Nour/ });
    expect(row).toHaveTextContent('500 EGP');
    expect(row).toHaveAttribute('href', '/admin/orders/2');
  });

  it('says why a payment cannot be confirmed', async () => {
    open({
      'POST /admin/payments/5/confirm': new Refusal(
        409,
        'This payment is already rejected.',
      ),
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Confirm payment' }),
    );
    expect(
      await screen.findByText('This payment is already rejected.'),
    ).toBeVisible();
  });

  it('says when there is nothing to check', async () => {
    open({ [LIST]: list(checked) });
    expect(await screen.findByText('Nothing to check')).toBeVisible();
  });

  it('undoes a check from the order, after asking once more', async () => {
    const { changes } = openDashboard('/admin/orders/1', {
      'GET /admin/orders/1': pricedOrder({
        status: 'deposit_paid',
        paidEgp: '693.00',
        payments: [{ ...waiting, status: 'confirmed', confirmedEgp: '693.00' }],
      }),
      'POST /admin/payments/5/reopen': {},
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Undo confirm' }),
    );
    expect(changes).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Yes, undo it' }));
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].request).toBe('POST /admin/payments/5/reopen');
  });
});

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { openDashboard, SETTINGS } from '../test-dashboard.tsx';

const RATES = 'GET /admin/exchange-rates';
const rates = [
  { id: 2, aedToEgp: '16.5', effectiveFrom: '2027-01-05T10:00:00.000Z' },
  { id: 1, aedToEgp: '16.2', effectiveFrom: '2026-12-05T10:00:00.000Z' },
];
const open = (answers: Record<string, unknown> = {}) =>
  openDashboard('/admin/settings', { [RATES]: rates, ...answers });
const retype = async (label: string, text: string) => {
  const field = await screen.findByLabelText(label);
  await userEvent.clear(field);
  if (text) await userEvent.type(field, text);
  return field;
};

describe('Settings', () => {
  it('saves all of them, without making up an InstaPay address', async () => {
    const { changes } = open({ 'PUT /admin/settings': SETTINGS });
    await retype('Alexandria delivery, EGP', '80');
    await retype('Hours to pay the deposit', '48');
    await userEvent.click(
      screen.getByRole('button', { name: 'Save settings' }),
    );
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({
      ...SETTINGS,
      alexandriaFeeEgp: '80',
      quoteHours: 48,
      instapayAddress: null,
    });
    expect(await screen.findByText('Saved')).toBeVisible();
  });

  it('refuses what the API would refuse, next to the field', async () => {
    const { changes } = open();
    const hours = await retype('Hours to pay the deposit', '200');
    const address = await retype('InstaPay address', 'two words');
    await userEvent.click(
      screen.getByRole('button', { name: 'Save settings' }),
    );
    await waitFor(() => expect(hours).toBeInvalid());
    expect(address).toBeInvalid();
    expect(changes).toHaveLength(0);
  });

  it('warns while customers cannot pay', async () => {
    open();
    expect(
      await screen.findByText(/Customers cannot pay until you add it/),
    ).toBeVisible();
  });

  it('sets a new exchange rate', async () => {
    const { changes } = open({ 'POST /admin/exchange-rates': rates[0] });
    expect(await screen.findByText('16.5 EGP')).toBeVisible();
    const rate = await retype('New rate', '165');
    const set = screen.getByRole('button', { name: 'Set the rate' });
    await userEvent.click(set);
    await waitFor(() => expect(rate).toBeInvalid());
    expect(changes).toHaveLength(0);
    await retype('New rate', '16.75');
    await userEvent.click(set);
    await waitFor(() => expect(changes).toHaveLength(1));
    expect(changes[0].body).toEqual({ aedToEgp: '16.75' });
  });
});

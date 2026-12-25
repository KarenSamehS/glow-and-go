import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { answerInstead } from '../api/client.ts';
import { createQueryClient } from '../api/query-client.ts';
import Demo from './Demo.tsx';

const fetch = vi.fn();
vi.stubGlobal('fetch', fetch);

beforeEach(() => fetch.mockClear());
afterAll(() => answerInstead(null));

function open(path: string) {
  window.history.replaceState(null, '', path);
  render(
    <QueryClientProvider client={createQueryClient()}>
      <Demo />
    </QueryClientProvider>,
  );
}

it.each([
  ['/demo', 'Salma'],
  ['/demo/admin/orders/2', 'Tell Nour on WhatsApp'],
  ['/demo/admin/orders/9', 'Set the price'],
  ['/demo/admin/orders/10', 'Omar'],
  ['/demo/admin/payments', 'Checked before'],
  ['/demo/admin/batches', 'Demo order 1'],
  ['/demo/admin/batches/1', /First shipment/],
  ['/demo/admin/settings', 'Settings'],
])('shows %s without asking the real API', async (path, text) => {
  open(path);
  expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
  expect(screen.getByText(/This is a demo/)).toBeVisible();
  expect(window.location.pathname).toMatch(/^\/demo\/admin/);
  expect(fetch).not.toHaveBeenCalled();
});

it('finds orders with the filters and the search', async () => {
  open('/demo/admin?status=delivered');
  await screen.findByText('Nour');
  expect(screen.queryByText('Omar')).toBeNull();
  await userEvent.type(screen.getByLabelText('Search'), 'sal');
  await vi.waitFor(() => expect(screen.queryByText('Nour')).toBeNull());
  expect(screen.getByText('Salma')).toBeVisible();
});

it('shows a suggested total, and saves nothing', async () => {
  // Youssef's price ran out, so the suggestion is worked out again.
  open('/demo/admin/orders/7');
  const form = await screen.findByRole('region', { name: 'Next step' });
  const confirm = within(form).getByRole('button', { name: 'Confirm price' });
  await vi.waitFor(() => expect(confirm).toBeEnabled());
  await userEvent.click(confirm);
  expect(await within(form).findByRole('alert')).toHaveTextContent(
    'This is a demo, so nothing is saved.',
  );
  expect(fetch).not.toHaveBeenCalled();
});

it('opens a new request without an error, and says it cannot price it', async () => {
  open('/demo/admin/orders/9');
  const form = await screen.findByRole('region', { name: 'Next step' });
  const [original] = within(form).getAllByLabelText('Original price in AED');
  expect(within(form).getByRole('alert')).toBeEmptyDOMElement();
  await userEvent.type(original, '1');
  await vi.waitFor(() =>
    expect(within(form).getByRole('alert')).toHaveTextContent(
      'The demo cannot work out new prices.',
    ),
  );
  expect(fetch).not.toHaveBeenCalled();
});

import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api/client.ts';
import { problem } from './queries.ts';
import { openDashboard, pricedOrder, Refusal } from './test-dashboard.tsx';

const refused = (mistakes: string[], reason: string | null = null) =>
  problem(new ApiError(400, reason, mistakes));

describe('What was not accepted', () => {
  it('names each field once, as the forms do', () => {
    expect(
      refused([
        'depositPaidEgp must be text holding a number',
        'contactPhone must be an Egyptian mobile number',
        'items.1.sheinUrl must be an https link on shein.com',
        'items.1.sheinUrl must be a string',
      ]),
    ).toBe(
      'This was not accepted. Check: deposit; mobile number; item 2, SHEIN link. If that is right, refresh this page and try again.',
    );
  });

  it('says so if this page sends something the API does not know', () => {
    expect(refused(['property isPaid should not exist'])).toMatch(
      /Refresh this page and try again/,
    );
  });

  it('gives the reason when the API wrote one', () => {
    expect(refused([], "Type SHEIN's price of every item.")).toBe(
      "Type SHEIN's price of every item.",
    );
  });
});

describe('A page that is older than the site', () => {
  const page = document.createElement('script');
  page.type = 'module';
  page.setAttribute('src', '/assets/index-old.js');
  afterEach(() => page.remove());

  const open = (site: string) => {
    document.head.append(page);
    const answers: Record<string, unknown> = {
      'GET /': `<script type="module" src="/assets/index-${site}.js"></script>`,
      'GET /admin/orders/1': pricedOrder(),
      'POST /admin/orders/1/skip-deposit': new Refusal(400, [
        'depositPaidEgp must be text',
      ]),
    };
    openDashboard('/admin/orders/1', answers);
    return answers;
  };

  it('asks for a refresh', async () => {
    open('new');
    expect(
      await screen.findByRole('button', { name: 'Refresh' }),
    ).toBeVisible();
  });

  it('looks again after a change, and stays quiet until then', async () => {
    const answers = open('old');
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'No deposit for this customer',
      }),
    );
    expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull();
    answers['GET /'] = '<script src="/assets/index-new.js"></script>';
    await userEvent.click(
      screen.getByRole('button', { name: 'Yes, no deposit' }),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Refresh' })).toBeVisible(),
    );
    expect(screen.getByText(/Check: deposit/)).toBeVisible();
  });
});
